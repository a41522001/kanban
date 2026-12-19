using Microsoft.EntityFrameworkCore;
using DonationApi.Donations;

namespace DonationApi.Persistence;

public class DonationDbContext(
    DbContextOptions<DonationDbContext> options
) : DbContext(options)
{
    public DbSet<Donation> Donations => Set<Donation>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Donation>(entity =>
        {
            entity.ToTable("donations", table =>
            {
                table.HasCheckConstraint(
                    "ck_donations_amount",
                    "amount > 0");

                table.HasCheckConstraint(
                    "ck_donations_status",
                    "status IN ('pending', 'paid', 'failed')");
            });

            entity.Property(x => x.Id)
                .HasColumnName("id");

            entity.Property(x => x.MerchantOrderNo)
                .HasColumnName("merchant_order_no")
                .HasMaxLength(30)
                .IsRequired();

            entity.HasIndex(x => x.MerchantOrderNo)
                .IsUnique();

            entity.Property(x => x.Amount)
                .HasColumnName("amount");

            entity.Property(x => x.Status)
                .HasColumnName("status")
                .HasConversion(
                    status => status.ToString().ToLowerInvariant(),
                    value => Enum.Parse<DonationStatus>(value, true))
                .HasMaxLength(16)
                .HasDefaultValue(DonationStatus.Pending);

            entity.Property(x => x.TradeNo)
                .HasColumnName("trade_no")
                .HasMaxLength(32);

            entity.HasIndex(x => x.TradeNo)
                .IsUnique();

            entity.Property(x => x.CreatedAt)
                .HasColumnName("created_at");

            entity.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at");

            entity.Property(x => x.PaidAt)
                .HasColumnName("paid_at");
        });
    }
}
