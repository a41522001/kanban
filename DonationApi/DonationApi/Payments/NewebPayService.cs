using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using DonationApi.Donations;
using Microsoft.Extensions.Options;

namespace DonationApi.Payments;

public class NewebPayService(IOptions<NewebPayOptions> options)
{
    public string EncryptTradeInfo(string plainText)
    {
        var settings = GetValidatedOptions();
        var key = Encoding.UTF8.GetBytes(settings.HashKey);
        var iv = Encoding.UTF8.GetBytes(settings.HashIv);

        using var aes = Aes.Create();
        aes.Key = key;

        var plainTextBytes = Encoding.UTF8.GetBytes(plainText);
        var encrypted = aes.EncryptCbc(plainTextBytes, iv, PaddingMode.PKCS7);

        return Convert.ToHexString(encrypted).ToLowerInvariant();
    }

    public string CreateTradeSha(string tradeInfo)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(tradeInfo);
        var settings = GetValidatedOptions();
        var source = $"HashKey={settings.HashKey}&{tradeInfo}&HashIV={settings.HashIv}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(source));

        return Convert.ToHexString(hash);
    }

    public async Task<NewebPayCheckout> CreateCheckoutAsync(Donation donation)
    {
        var settings = GetValidatedOptions();
        if (string.IsNullOrWhiteSpace(settings.MerchantId) ||
            string.IsNullOrWhiteSpace(settings.Version) ||
            string.IsNullOrWhiteSpace(settings.GatewayUrl) ||
            string.IsNullOrWhiteSpace(settings.NotifyUrl) ||
            string.IsNullOrWhiteSpace(settings.ReturnUrl))
        {
            throw new InvalidOperationException("藍新付款設定不完整。");
        }

        var parameters = new Dictionary<string, string>
        {
            ["MerchantID"] = settings.MerchantId,
            ["RespondType"] = "JSON",
            ["TimeStamp"] = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture),
            ["Version"] = settings.Version,
            ["MerchantOrderNo"] = donation.MerchantOrderNo,
            ["Amt"] = donation.Amount.ToString(CultureInfo.InvariantCulture),
            ["ItemDesc"] = "Flowboard Donation",
            ["CREDIT"] = "1",
            ["NotifyURL"] = settings.NotifyUrl,
            ["ReturnURL"] = settings.ReturnUrl
        };

        using var content = new FormUrlEncodedContent(parameters);
        var plainText = await content.ReadAsStringAsync();
        var tradeInfo = EncryptTradeInfo(plainText);
        var tradeSha = CreateTradeSha(tradeInfo);

        return new NewebPayCheckout(settings.GatewayUrl, "POST", new Dictionary<string, string>
        {
            ["MerchantID"] = settings.MerchantId,
            ["TradeInfo"] = tradeInfo,
            ["TradeSha"] = tradeSha,
            ["Version"] = settings.Version
        });
    }
    
    private NewebPayOptions GetValidatedOptions()
    {
        var settings = options.Value;
        if (Encoding.UTF8.GetByteCount(settings.HashKey) != 32 ||
            Encoding.UTF8.GetByteCount(settings.HashIv) != 16)
        {
            throw new InvalidOperationException("藍新 HashKey 必須為 32 bytes，HashIv 必須為 16 bytes。");
        }

        return settings;
    }
}
