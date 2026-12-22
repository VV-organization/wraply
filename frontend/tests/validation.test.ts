import {test} from "node:test";
import assert from "node:assert/strict";
import {validTradeUrl} from "../src/lib/validation.ts";
test("trade URL is fixed to Steam and requires partner and token",()=>{
  assert.equal(validTradeUrl("https://steamcommunity.com/tradeoffer/new/?partner=12345678&token=AbCd_-12"),true);
  for(const url of ["https://steamcommunity.com.evil.test/tradeoffer/new/?partner=123&token=AbCd_-12","javascript:alert(1)","https://steamcommunity.com/tradeoffer/new/?partner=123&token=x","https://steamcommunity.com/tradeoffer/new/?partner=123&token=AbCd_-12&token=other"]){assert.equal(validTradeUrl(url),false);}
});
