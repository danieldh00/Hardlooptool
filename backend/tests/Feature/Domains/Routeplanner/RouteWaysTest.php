<?php

namespace Tests\Feature\Domains\Routeplanner;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class RouteWaysTest extends TestCase
{
    use RefreshDatabase;

    private const QUERY = '/api/route/ways?lat=52.3&lon=5.3&radius=500';

    /**
     * An Overpass answer with one road, the same for every tile (so a road over a tile edge is deduplicated).
     *
     * @return array<string, mixed>
     */
    private function overpass(int $id = 1): array
    {
        return ['elements' => [
            ['type' => 'way', 'id' => $id, 'bounds' => ['minlat' => 1], 'nodes' => [1, 2], 'tags' => ['highway' => 'residential', 'lit' => 'yes'], 'geometry' => [['lat' => 52.3, 'lon' => 5.3], ['lat' => 52.301, 'lon' => 5.301]]],
            ['type' => 'node', 'id' => 99],
            ['type' => 'way', 'id' => 2, 'tags' => ['highway' => 'path'], 'geometry' => [['lat' => 52.3, 'lon' => 5.3]]],
        ]];
    }

    /**
     * Replaces the fake answers (a second Http::fake call would only add stubs behind the first ones).
     *
     * @param  array<string, mixed>  $stubs
     */
    private function refake(array $stubs): void
    {
        Http::swap(new Factory);
        Http::fake($stubs);
    }

    private function signIn(): void
    {
        $this->actingAs(User::factory()->create());
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson(self::QUERY)->assertUnauthorized();
    }

    public function test_query_is_validated(): void
    {
        $this->signIn();

        $this->getJson('/api/route/ways')->assertStatus(422)->assertJsonValidationErrors(['lat', 'lon', 'radius']);
        $this->getJson('/api/route/ways?lat=52.3&lon=5.3&radius=50')->assertStatus(422)->assertJsonValidationErrors(['radius']);
        $this->getJson('/api/route/ways?lat=952.3&lon=5.3&radius=500')->assertStatus(422)->assertJsonValidationErrors(['lat']);
    }

    public function test_an_area_that_needs_too_many_tiles_is_refused_without_calling_overpass(): void
    {
        $this->signIn();
        Http::fake();

        $this->getJson('/api/route/ways?lat=52.3&lon=5.3&radius=15000')->assertStatus(422)->assertJson(['error' => 'too_large']);
        Http::assertNothingSent();
    }

    public function test_roads_come_from_overpass_once_and_then_from_the_shared_cache(): void
    {
        $this->signIn();
        Http::fake(['*' => Http::response($this->overpass())]);

        $first = $this->getJson(self::QUERY)->assertOk();
        $tiles = $first->json('tiles.total');
        $this->assertIsInt($tiles);
        $this->assertGreaterThanOrEqual(1, $tiles);
        $this->assertSame(0, $first->json('tiles.cached'));
        Http::assertSentCount($tiles);

        // One way, however many tiles delivered it; only highways with a usable geometry, without Overpass extras.
        $this->assertCount(1, $first->json('elements'));
        $this->assertSame(['type' => 'way', 'id' => 1, 'tags' => ['highway' => 'residential', 'lit' => 'yes'], 'geometry' => [['lat' => 52.3, 'lon' => 5.3], ['lat' => 52.301, 'lon' => 5.301]]], $first->json('elements.0'));

        // Another device, a slightly different circle inside the same tiles: no new Overpass request.
        $second = $this->getJson('/api/route/ways?lat=52.3&lon=5.3&radius=400')->assertOk();
        Http::assertSentCount($tiles);
        $this->assertSame($second->json('tiles.total'), $second->json('tiles.cached'));
    }

    public function test_the_query_asks_overpass_for_the_bounding_box_of_the_tile(): void
    {
        $this->signIn();
        Http::fake(['*' => Http::response($this->overpass())]);

        $this->getJson('/api/route/ways?lat=52.31&lon=5.32&radius=100')->assertOk();

        Http::assertSent(function (Request $request): bool {
            $data = $request->data();
            $query = $data['data'] ?? '';

            return is_string($query)
                && str_contains($query, 'way(52.300000,5.310000,52.320000,5.340000)')
                && str_contains($query, '"highway"~"^(footway|path|')
                && ! str_contains($request->url(), 'kumi');
        });
    }

    public function test_the_next_mirror_is_tried_when_the_first_fails(): void
    {
        $this->signIn();
        Http::fake([
            'overpass-api.de/*' => Http::response('busy', 429),
            'overpass.kumi.systems/*' => Http::response($this->overpass(7)),
        ]);

        $response = $this->getJson('/api/route/ways?lat=52.31&lon=5.32&radius=100')->assertOk();

        $this->assertSame(7, $response->json('elements.0.id'));
    }

    public function test_without_cache_and_without_overpass_the_answer_is_502(): void
    {
        $this->signIn();
        Http::fake(['*' => Http::response('down', 503)]);

        $this->getJson(self::QUERY)->assertStatus(502)->assertJson(['error' => 'overpass_unavailable']);
    }

    public function test_an_old_tile_is_refreshed_and_kept_when_overpass_is_down(): void
    {
        $this->signIn();
        Http::fake(['*' => Http::response($this->overpass())]);
        $this->getJson(self::QUERY)->assertOk();

        $this->travel(31)->days();
        $this->refake(['*' => Http::response('down', 503)]);
        $stale = $this->getJson(self::QUERY)->assertOk();
        $this->assertSame($stale->json('tiles.total'), $stale->json('tiles.stale'));
        $this->assertCount(1, $stale->json('elements'));

        $this->refake(['*' => Http::response($this->overpass(5))]);
        $fresh = $this->getJson(self::QUERY)->assertOk();
        $this->assertSame(5, $fresh->json('elements.0.id'));
        $this->assertSame(0, $fresh->json('tiles.stale'));
    }
}
