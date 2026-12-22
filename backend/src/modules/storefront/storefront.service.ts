import { WRAPS_RATE, WALLET_TOP_UP } from '../../common/money/wraps';
import { STEAM_REFILL_MIN_RUB, STEAM_REFILL_MAX_RUB, STEAM_REFILL_FEE_BASIS_POINTS } from '../catalog/steam-refill-product';
import { DatabaseService } from '../../common/database/database.service';
import { hasConfirmedPricing } from '../catalog/pricing-policy';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { APP_CONFIG } from '../../config/app-config.module';
import { type AppConfig } from '../../config/app-config';
import { commerceCapabilities } from '../../config/commerce-capabilities';
@Injectable()
export class StorefrontService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(DatabaseService) private readonly database?: DatabaseService) {}
  async getConfig() {
    const capabilities = commerceCapabilities(this.config);
    if (this.config.nodeEnv === "production" && capabilities.checkoutEnabled) {
      capabilities.checkoutEnabled = await hasConfirmedPricing(this.database);
    }
    return {
      currency: 'Wraps' as const,
      rate: WRAPS_RATE,
      rateVersion: 'wraply-5-9-v1',
      walletTopUp: WALLET_TOP_UP,
      steamRefill: { minimumRubMinor: STEAM_REFILL_MIN_RUB * 100, maximumRubMinor: STEAM_REFILL_MAX_RUB * 100, stepRubMinor: 100 },
      steamFeeBps: STEAM_REFILL_FEE_BASIS_POINTS,
      paymentMethods: capabilities.walletTopUpEnabled ? this.config.arcoPay.paymentMethods ?? ["sbp"] : [],
      capabilities,
    };
  }
}
