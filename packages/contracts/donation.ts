export interface CreateDonationRequest {
  amount: number;
}

export interface NewebPayCheckout {
  url: string;
  method: "POST";
  fields: {
    MerchantID: string;
    TradeInfo: string;
    TradeSha: string;
    Version: string;
  };
}

export interface DonationCheckoutResult {
  id: string;
  amount: number;
  status: "pending";
  checkout: NewebPayCheckout;
}
