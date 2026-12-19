namespace DonationApi.Donations;

public static class DonationEndpoints
{
    public static void MapDonationEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/donations");

        group.MapGet("/{id}", (string id) =>
        {
            return Results.Ok(id);
        });
    }
}