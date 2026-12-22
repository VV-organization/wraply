import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {commerceFixture,type CommerceFixture,type FixtureIdentity,responseBody} from '../../test-support/commerce-fixture';
import {SihProviderError} from '../providers/sih/sih.client';
import {WalletService} from '../wallet/wallet.service';
const databaseUrl=process.env.WRAPLY_TEST_DATABASE_URL;
describe.skipIf(!databaseUrl)('quoted payment HTTP boundary',()=>{
 let f:CommerceFixture,owner:FixtureIdentity,email:FixtureIdentity;
 beforeAll(async()=>{if(!databaseUrl)throw new Error('test database missing');f=await commerceFixture(databaseUrl);owner=await f.identity('wallet-http');email=await f.identity('email-http',false);await f.pool.query("INSERT INTO email_identities(email,user_id,verified_at) VALUES ('owner@example.test',$1,now()),('steam@example.test',$2,now())",[email.userId,owner.userId]);});
 afterAll(async()=>{await f.close();});
 it('rejects customer-session bypass and unquoted amounts; contact email does not create an identity',async()=>{
  await f.http().post('/payments/steam-refill/sessions').send({amountRub:50,steamLogin:'player',email:'guest@example.test'}).expect(401);
  await f.http().post('/payments/top-up/sessions').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).set('idempotency-key',f.key()).send({coinAmountMinor:100000}).expect(400);
  await f.http().post('/payments/steam-refill/quotes').set('Cookie',email.cookie).set('x-csrf-token',email.csrf).send({amountRub:50,steamLogin:'player',email:'foreign@example.test'}).expect(200);
  expect((await f.pool.query("SELECT * FROM email_identities WHERE email IN ('guest@example.test','foreign@example.test')")).rowCount).toBe(0);
 });
 it('creates one quoted top-up, verifies callback signature, survives restart and credits once',async()=>{
  const quote=responseBody<{quoteId:string;fiatAmountMinor:number}>(await f.http().post('/payments/top-up/quotes').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).send({coinAmountMinor:100000}).expect(200));expect(quote.fiatAmountMinor).toBe(180000);
  const key=f.key(),command={quoteId:quote.quoteId,acceptedFiatMinor:quote.fiatAmountMinor};
  const payment=responseBody<{id:string}>(await f.http().post('/payments/top-up/sessions').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).set('idempotency-key',key).send(command).expect(200));
  expect((await f.captured(payment.id,180000,'bad-signature',false)).status).toBe(401);expect((await f.app.get(WalletService).getBalance(owner.userId)).availableCoinMinor).toBe(0);
  expect((await f.captured(payment.id,1,'wrong-amount')).body).toMatchObject({status:'rejected'});
  await f.restart();const replay=await f.http().post('/payments/top-up/sessions').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).set('idempotency-key',key).send(command).expect(200);expect(replay.body).toMatchObject({id:payment.id});
  expect((await f.captured(payment.id,180000)).body).toMatchObject({status:'processed'});expect((await f.captured(payment.id,180000)).body).toMatchObject({status:'duplicate'});
  expect((await f.app.get(WalletService).getBalance(owner.userId)).availableCoinMinor).toBe(100000);
  await f.http().get(`/payments/sessions/${payment.id}`).set('Cookie',email.cookie).expect(404);
 });
 it('reports invalid, rejected and temporarily unavailable Steam logins without opening a session', async () => {
  const quote = (steamLogin: string) => f.http().post('/payments/steam-refill/quotes')
   .set('Cookie', owner.cookie).set('x-csrf-token', owner.csrf)
   .send({amountRub: 1000, steamLogin, email: 'buyer@example.test'});
  const check = f.provider.checkSteamAccount;
  check.mockClear();
  const invalid = await quote('76561198000000900').expect(400);
  expect(invalid.body).toMatchObject({code: 'INVALID_STEAM_REFILL'});
  expect(check).not.toHaveBeenCalled();
  check.mockRejectedValueOnce(new SihProviderError('permanent', 'SIH_REQUEST_REJECTED'));
  const rejected = await quote('invalid-login').expect(400);
  expect(rejected.body).toMatchObject({code: 'STEAM_LOGIN_REJECTED'});
  check.mockRejectedValueOnce(new SihProviderError('retryable', 'SIH_CONTRACT_SUSPECT'));
  await quote('login').expect(503);
  const valid = await quote('actual-login').expect(200);
  expect(valid.body).toMatchObject({amountRub: 1000, fiatAmountMinor: 105000, feeRubMinor: 5000});
  expect((await f.pool.query('SELECT id FROM steam_refill_payments')).rowCount).toBe(0);
 });
 it('verified email can quote direct Steam but cannot top up a Wraps wallet',async()=>{
  await f.http().post('/payments/top-up/quotes').set('Cookie',email.cookie).set('x-csrf-token',email.csrf).send({coinAmountMinor:100000}).expect(400);
  const quote=responseBody<{quoteId:string}>(await f.http().post('/payments/steam-refill/quotes').set('Cookie',email.cookie).set('x-csrf-token',email.csrf).send({amountRub:50,steamLogin:'player-login'}).expect(200));
  await f.http().post('/payments/steam-refill/sessions').set('Cookie',email.cookie).set('x-csrf-token',email.csrf).set('idempotency-key',f.key()).send({quoteId:quote.quoteId,acceptedFiatMinor:5250}).expect(200);
  expect((await f.pool.query('SELECT * FROM wallet_transactions WHERE user_id=$1',[email.userId])).rowCount).toBe(0);
 });
});
