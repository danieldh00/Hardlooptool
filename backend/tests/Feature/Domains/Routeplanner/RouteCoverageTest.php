<?php

namespace Tests\Feature\Domains\Routeplanner;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class RouteCoverageTest extends TestCase
{
    use RefreshDatabase;

    private const QUERY = '/api/roads/coverage?lat=52.31&lon=5.32&radius=1500';

    protected function setUp(): void
    {
        parent::setUp();
        config(['routeplanner.pause_ms' => 0]);
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson(self::QUERY)->assertUnauthorized();
    }

    public function test_query_is_validated(): void
    {
        $this->actingAs(User::factory()->create());

        $this->getJson('/api/roads/coverage')->assertStatus(422)->assertJsonValidationErrors(['lat', 'lon', 'radius']);
        $this->getJson('/api/roads/coverage?lat=52.3&lon=5.3&radius=30001')->assertStatus(422)->assertJsonValidationErrors(['radius']);
    }

    public function test_nothing_is_loaded_before_a_preload_and_cached_tiles_show_up_after_it(): void
    {
        $this->actingAs(User::factory()->create());
        Http::fake(['*' => Http::response(['elements' => []])]);

        $empty = $this->getJson(self::QUERY)->assertOk();
        $this->assertSame([], $empty->json('tiles'));
        $this->assertEqualsWithDelta(0.02, $empty->json('tileLat'), 0.0001);

        // Loading one area, then looking at a bigger circle around it: the loaded tiles are still there (an extension adds to them).
        $this->getJson('/api/roads?lat=52.31&lon=5.32&radius=1500')->assertOk();
        $small = $this->getJson(self::QUERY)->assertOk()->json('tiles');
        $this->assertIsArray($small);
        $this->assertNotEmpty($small);

        $this->getJson('/api/roads?lat=52.35&lon=5.40&radius=1500')->assertOk();
        $big = $this->getJson('/api/roads/coverage?lat=52.33&lon=5.36&radius=10000')->assertOk()->json('tiles');
        $this->assertIsArray($big);
        $this->assertGreaterThan(count($small), count($big));
    }
}
