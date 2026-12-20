<?php

namespace Tests\Feature\Domains\Routeplanner;

use App\Domains\Routeplanner\WarmAreaJob;
use App\Domains\Routeplanner\WarmAreaStatus;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class RouteWaysTest extends TestCase
{
    use RefreshDatabase;

    private const QUERY = '/api/roads?lat=52.31&lon=5.32&radius=1500';

    /**
     * An Overpass answer with one usable road, the same for every tile (so a road over a tile edge is deduplicated).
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

    protected function setUp(): void
    {
        parent::setUp();
        config(['routeplanner.pause_ms' => 0]);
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

        $this->getJson('/api/roads')->assertStatus(422)->assertJsonValidationErrors(['lat', 'lon', 'radius']);
        $this->getJson('/api/roads?lat=52.3&lon=5.3&radius=1000')->assertStatus(422)->assertJsonValidationErrors(['radius']);
        $this->getJson('/api/roads?lat=52.3&lon=5.3&radius=6001')->assertStatus(422)->assertJsonValidationErrors(['radius']);
        $this->getJson('/api/roads?lat=952.3&lon=5.3&radius=2000')->assertStatus(422)->assertJsonValidationErrors(['lat']);
    }

    public function test_an_area_that_needs_too_many_tiles_is_refused_without_calling_overpass(): void
    {
        $this->signIn();
        config(['routeplanner.max_tiles' => 2]);
        Http::fake();

        $this->getJson(self::QUERY)->assertStatus(422)->assertJson(['error' => 'too_large']);
        Http::assertNothingSent();
    }

    public function test_roads_come_from_overpass_once_and_then_from_the_shared_cache(): void
    {
        $this->signIn();
        Http::fake(['*' => Http::response($this->overpass())]);

        $first = $this->getJson(self::QUERY)->assertOk();
        $sent = Http::recorded()->count();
        $this->assertGreaterThan(1, $sent);

        // One way, however many tiles delivered it; only roads with a usable geometry, only the fields the planner needs.
        $ways = $first->json('ways');
        $this->assertIsArray($ways);
        $this->assertCount(1, $ways);
        $this->assertSame(['id' => 1, 'tags' => ['highway' => 'residential', 'lit' => 'yes'], 'geometry' => [['lat' => 52.3, 'lon' => 5.3], ['lat' => 52.301, 'lon' => 5.301]]], $ways[0]);
        $this->assertEqualsWithDelta(now()->getTimestamp() * 1000, $first->json('cachedAt'), 5000);

        // Another device: no new Overpass request.
        $this->getJson(self::QUERY)->assertOk()->assertJsonCount(1, 'ways');
        $this->assertSame($sent, Http::recorded()->count());
    }

    public function test_the_query_asks_overpass_for_the_bounding_box_of_the_tile(): void
    {
        $this->signIn();
        Http::fake(['*' => Http::response($this->overpass())]);

        $this->getJson(self::QUERY)->assertOk();

        Http::assertSent(function (Request $request): bool {
            $query = $request->data()['data'] ?? '';

            return is_string($query)
                && str_contains($query, 'way(52.300000,5.310000,52.320000,5.340000)')
                && str_contains($query, '"highway"~"^(footway|path|')
                && str_ends_with($query, ';out tags geom;');
        });
    }

    public function test_the_next_mirror_is_tried_when_the_first_fails(): void
    {
        $this->signIn();
        Http::fake([
            'overpass-api.de/*' => Http::response('busy', 429),
            'overpass.kumi.systems/*' => Http::response($this->overpass(7)),
        ]);

        $response = $this->getJson(self::QUERY)->assertOk();

        $this->assertSame(7, $response->json('ways.0.id'));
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
        $fetched = now()->getTimestamp() * 1000;

        $this->travel(31)->days();
        $this->refake(['*' => Http::response('down', 503)]);
        $stale = $this->getJson(self::QUERY)->assertOk();
        $this->assertEqualsWithDelta($fetched, $stale->json('cachedAt'), 5000);
        $this->assertCount(1, (array) $stale->json('ways'));

        $this->refake(['*' => Http::response($this->overpass(5))]);
        $fresh = $this->getJson(self::QUERY)->assertOk();
        $this->assertSame(5, $fresh->json('ways.0.id'));
        $this->assertEqualsWithDelta(now()->getTimestamp() * 1000, $fresh->json('cachedAt'), 5000);
    }

    public function test_a_slow_area_is_filled_over_several_requests(): void
    {
        $this->signIn();
        config(['routeplanner.budget_seconds' => 0.001]);
        Http::fake(['*' => Http::response($this->overpass())]);

        // Budget gone before the first tile: nothing fetched, so a plain 502.
        $this->getJson(self::QUERY)->assertStatus(502);

        // Enough budget for tiles to be fetched, but Overpass fails after the first one: 202 with what is still missing.
        config(['routeplanner.budget_seconds' => 35]);
        $calls = 0;
        $this->refake(['*' => function () use (&$calls) {
            return ++$calls === 1 ? Http::response($this->overpass()) : Http::response('busy', 429);
        }]);
        $partial = $this->getJson(self::QUERY)->assertStatus(202);
        $this->assertGreaterThan(0, $partial->json('pending'));

        // The fetched tile stays cached: the next round only asks for the rest and completes.
        $this->refake(['*' => Http::response($this->overpass())]);
        $this->getJson(self::QUERY)->assertOk()->assertJsonMissingPath('pending');
    }

    public function test_one_tile_that_keeps_failing_does_not_block_the_tiles_behind_it(): void
    {
        $this->signIn();
        $calls = 0;
        // All mirrors fail for the first tile only (one call per mirror), every later tile answers.
        $this->refake(['*' => function () use (&$calls) {
            return ++$calls <= count((array) config('routeplanner.overpass_urls')) ? Http::response('busy', 429) : Http::response($this->overpass());
        }]);

        $partial = $this->getJson(self::QUERY)->assertStatus(202);
        $this->assertSame(1, $partial->json('pending'));

        $this->refake(['*' => Http::response($this->overpass())]);
        $this->getJson(self::QUERY)->assertOk()->assertJsonMissingPath('pending');
    }

    public function test_preload_starts_a_background_job_one_at_a_time(): void
    {
        $this->signIn();
        Bus::fake();
        $body = ['lat' => 52.31, 'lon' => 5.32, 'radius' => 9000];

        $this->getJson('/api/roads/warm')->assertOk()->assertJson(['state' => 'none']);
        $this->postJson('/api/roads/warm', $body)->assertStatus(202)->assertJson(['state' => 'running', 'radius' => 9000]);
        Bus::assertDispatched(WarmAreaJob::class, 1);

        $this->postJson('/api/roads/warm', $body)->assertStatus(409)->assertJson(['error' => 'busy']);
        Bus::assertDispatched(WarmAreaJob::class, 1);
        $this->getJson('/api/roads/warm')->assertOk()->assertJson(['state' => 'running']);
    }

    public function test_preload_counts_cached_tiles_as_done_and_skips_a_fully_cached_area(): void
    {
        $this->signIn();
        Bus::fake();
        Http::fake(['*' => Http::response($this->overpass())]);
        // A route request caches the tiles around the start.
        $this->getJson(self::QUERY)->assertOk();

        $partial = $this->postJson('/api/roads/warm', ['lat' => 52.31, 'lon' => 5.32, 'radius' => 9000])->assertStatus(202)->assertJson(['state' => 'running']);
        $this->assertGreaterThan(0, $partial->json('missing'));
        $this->assertLessThan($partial->json('total'), $partial->json('missing'));
        Bus::assertDispatched(WarmAreaJob::class, 1);

        // Everything cached: done at once, no job.
        Bus::fake();
        app(WarmAreaStatus::class)->put('done', 1, 0, 1500);
        $this->postJson('/api/roads/warm', ['lat' => 52.31, 'lon' => 5.32, 'radius' => 1500])->assertStatus(202)->assertJson(['state' => 'done', 'missing' => 0]);
        Bus::assertNotDispatched(WarmAreaJob::class);
    }

    public function test_preload_is_validated_and_needs_login(): void
    {
        $this->postJson('/api/roads/warm', ['lat' => 52.3, 'lon' => 5.3, 'radius' => 9000])->assertUnauthorized();
        $this->getJson('/api/roads/warm')->assertUnauthorized();

        $this->signIn();
        Bus::fake();
        $this->postJson('/api/roads/warm', ['lat' => 52.3, 'lon' => 5.3, 'radius' => 20001])->assertStatus(422)->assertJsonValidationErrors(['radius']);
        config(['routeplanner.warm_max_tiles' => 5]);
        $this->postJson('/api/roads/warm', ['lat' => 52.3, 'lon' => 5.3, 'radius' => 9000])->assertStatus(422)->assertJson(['error' => 'too_large']);
        Bus::assertNothingDispatched();
    }

    public function test_the_job_fills_the_area_and_a_route_request_then_needs_no_overpass(): void
    {
        $this->signIn();
        Bus::fake();
        Http::fake(['*' => Http::response($this->overpass())]);
        $status = app(WarmAreaStatus::class);
        $status->put('running', 1, 1, 9000);

        app()->call([new WarmAreaJob(52.31, 5.32, 9000), 'handle']);

        $this->assertSame('done', $status->get()['state'] ?? null);
        $this->assertSame(0, $status->get()['missing']);
        Bus::assertNotDispatched(WarmAreaJob::class);
        $sent = Http::recorded()->count();
        $this->getJson(self::QUERY)->assertOk();
        $this->assertSame($sent, Http::recorded()->count());
    }

    public function test_the_job_queues_itself_while_tiles_are_missing_and_gives_up_without_progress(): void
    {
        Bus::fake();
        $calls = 0;
        Http::fake(['*' => function () use (&$calls) {
            return ++$calls <= 3 ? Http::response($this->overpass()) : Http::response('busy', 429);
        }]);
        $status = app(WarmAreaStatus::class);

        app()->call([new WarmAreaJob(52.31, 5.32, 6000), 'handle']);
        $this->assertSame('running', $status->get()['state'] ?? null);
        $this->assertGreaterThan(0, $status->get()['missing']);
        Bus::assertDispatched(WarmAreaJob::class, 1);

        // Overpass stays down: three rounds without progress end the run as failed.
        $this->refake(['*' => Http::response('down', 503)]);
        app()->call([new WarmAreaJob(52.31, 5.32, 6000, 2), 'handle']);
        $this->assertSame('failed', $status->get()['state']);
        Bus::assertDispatched(WarmAreaJob::class, 1);
    }

    public function test_a_stale_running_status_counts_as_failed_so_a_new_run_can_start(): void
    {
        $this->signIn();
        Bus::fake();
        app(WarmAreaStatus::class)->put('running', 10, 5, 9000);
        $this->travel(10)->minutes();

        $this->getJson('/api/roads/warm')->assertOk()->assertJson(['state' => 'failed']);
        $this->postJson('/api/roads/warm', ['lat' => 52.31, 'lon' => 5.32, 'radius' => 9000])->assertStatus(202);
    }

    public function test_an_overpass_runtime_error_is_no_result_and_the_next_mirror_is_used(): void
    {
        $this->signIn();
        Http::fake([
            'overpass-api.de/*' => Http::response(['elements' => [], 'remark' => 'runtime error: Query timed out in "query" at line 1']),
            'overpass.kumi.systems/*' => Http::response($this->overpass(9)),
        ]);

        $this->getJson(self::QUERY)->assertOk()->assertJsonPath('ways.0.id', 9);
    }

    public function test_an_empty_answer_is_cached_for_a_day_only(): void
    {
        $this->signIn();
        Http::fake(['*' => Http::response(['elements' => []])]);
        $this->getJson(self::QUERY)->assertOk()->assertJsonCount(0, 'ways');
        $sent = Http::recorded()->count();
        $this->getJson(self::QUERY)->assertOk();
        $this->assertSame($sent, Http::recorded()->count());

        $this->travel(2)->days();
        $this->refake(['*' => Http::response($this->overpass(3))]);
        $this->getJson(self::QUERY)->assertOk()->assertJsonPath('ways.0.id', 3);
    }

    public function test_the_page_can_drive_the_loading_itself_when_the_queue_is_silent(): void
    {
        $this->signIn();
        Bus::fake();
        Http::fake(['*' => Http::response($this->overpass())]);
        $body = ['lat' => 52.31, 'lon' => 5.32, 'radius' => 4000];

        // Started, but no worker ever runs the job: the status keeps its age and shows the centre of the area.
        $this->postJson('/api/roads/warm', $body)->assertStatus(202);
        $this->travel(2)->minutes();
        $silent = $this->getJson('/api/roads/warm')->assertOk()->assertJson(['state' => 'running', 'lat' => 52.31, 'lon' => 5.32]);
        $this->assertGreaterThanOrEqual(100, $silent->json('age'));

        // The page does the round itself: tiles really are fetched and cached, the run ends as done.
        $step = $this->postJson('/api/roads/warm/step', $body)->assertOk()->assertJson(['state' => 'done', 'missing' => 0, 'age' => 0]);
        $this->assertGreaterThan(5, $step->json('total'));
        $sent = Http::recorded()->count();
        $this->assertGreaterThanOrEqual($step->json('total'), $sent);
        $this->getJson('/api/roads?lat=52.31&lon=5.32&radius=1500')->assertOk()->assertJsonCount(1, 'ways');
        $this->assertSame($sent, Http::recorded()->count());
    }

    public function test_a_step_that_gets_nothing_from_overpass_ends_as_failed_with_the_reason(): void
    {
        $this->signIn();
        Http::fake(['*' => Http::response('down', 503)]);
        $body = ['lat' => 52.31, 'lon' => 5.32, 'radius' => 4000];

        $this->postJson('/api/roads/warm/step', $body)->assertOk()->assertJson(['state' => 'running']);
        $this->postJson('/api/roads/warm/step', $body)->assertOk()->assertJson(['state' => 'running']);
        $last = $this->postJson('/api/roads/warm/step', $body)->assertOk()->assertJson(['state' => 'failed']);
        $this->assertNotEmpty($last->json('error'));
    }

    public function test_the_step_is_validated_and_needs_login(): void
    {
        $this->postJson('/api/roads/warm/step', ['lat' => 52.3, 'lon' => 5.3, 'radius' => 4000])->assertUnauthorized();
        $this->signIn();
        $this->postJson('/api/roads/warm/step', ['lat' => 52.3, 'lon' => 5.3, 'radius' => 30000])->assertStatus(422);
    }

    public function test_diagnose_reports_overpass_queue_and_cache(): void
    {
        $this->getJson('/api/roads/diagnose')->assertUnauthorized();

        $this->signIn();
        Http::fake(['overpass-api.de/*' => Http::response('ok'), 'overpass.kumi.systems/*' => Http::response('busy', 503), '*' => Http::response('down', 500)]);

        $this->getJson('/api/roads/diagnose')->assertOk()->assertJson([
            'overpass' => ['overpass-api.de' => 'ok', 'overpass.kumi.systems' => 'HTTP 503'],
            'queue' => ['waiting' => 0, 'failed' => []],
            'cache' => 'ok',
        ]);
    }
}
