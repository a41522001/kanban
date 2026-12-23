namespace DonationApi.Payments;

public record NewebPayCheckout(
    string Url,
    string Method,
    Dictionary<string, string> Fields);
