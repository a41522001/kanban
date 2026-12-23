namespace DonationApi.Payments;

public class NewebPayOptions
{
    public string MerchantId { get; set; } = string.Empty;
    public string HashKey { get; set; } = string.Empty;
    public string HashIv { get; set; } = string.Empty;
    public string Version { get; set; } = string.Empty;
    public string GatewayUrl { get; set; } = string.Empty;
    public string NotifyUrl { get; set; } = string.Empty;
    public string ReturnUrl { get; set; } = string.Empty;
}