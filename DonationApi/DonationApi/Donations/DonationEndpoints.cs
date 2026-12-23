using DonationApi.Payments;
using DonationApi.Persistence;

namespace DonationApi.Donations;

public static class DonationEndpoints
{
    public static void MapDonationEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/donations");

        group.MapGet("/{id:guid}", async (
            Guid id,
            DonationDbContext db) =>
        {
            var donation = await db.Donations.FindAsync(id);
            if (donation == null)
            {
                return Results.NotFound();
            }
            return Results.Ok(new
            {
                donation.Id,
                donation.Amount,
                Status = donation.Status.ToString().ToLowerInvariant(),
                donation.PaidAt
            });
        });

        group.MapPost("/checkout", async (    
            CreateDonationRequest request,
            DonationDbContext db,
            NewebPayService newebPayService) =>
        {
            if (request.Amount <= 0)
            {
                return Results.BadRequest("金額必須大於 0");
            }
            var donation = new Donation
            {
                Amount = request.Amount,
                MerchantOrderNo = Guid.NewGuid().ToString("N")[..30]
            };
            
            var checkout = await newebPayService.CreateCheckoutAsync(donation);
            var url = $"/api/donations/{donation.Id}";
            db.Donations.Add(donation);
            await db.SaveChangesAsync();

            return Results.Created(url, new
            {
                donation.Id,
                donation.Amount,
                Status = donation.Status.ToString().ToLowerInvariant(),
                Checkout = checkout
            });
        });
    }
}