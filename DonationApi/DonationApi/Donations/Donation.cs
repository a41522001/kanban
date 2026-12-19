namespace DonationApi.Donations;

public class Donation
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public required string MerchantOrderNo { get; set; }

    public int Amount { get; set; }

    public DonationStatus Status { get; set; } = DonationStatus.Pending;

    public string? TradeNo { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public DateTimeOffset? PaidAt { get; set; }
}