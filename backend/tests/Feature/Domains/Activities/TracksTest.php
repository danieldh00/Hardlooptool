<?php

namespace Tests\Feature\Domains\Activities;

use App\Domains\Activities\ActivityWriter;
use App\Domains\Activities\TrackLine;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

final class TracksTest extends TestCase
{
    use RefreshDatabase;

    /**
     * @param  array<mixed, mixed>|null  $streams
     */
    private function activity(string $id, ?array $streams, int $startedAt = 1_790_000_000_000): void
    {
        $writer = app(ActivityWriter::class);
        $writer->write([['id' => $id, 'updatedAt' => 1_790_000_000_000, 'name' => 'Rondje', 'sport' => 'Run', 'startedAt' => $startedAt, 'distance' => 3000, 'movingTime' => 900]]);
        if ($streams !== null) {
            $writer->putStream($id, $streams);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function stream(int $samples = 100, float $lat = 52.0): array
    {
        return [
            't' => range(0, $samples - 1),
            'd' => array_map(static fn (int $i): float => $i * 3.0, range(0, $samples - 1)),
            'll' => array_map(static fn (int $i): array => [$lat + $i * 0.00003, 5.8], range(0, $samples - 1)),
        ];
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/tracks')->assertUnauthorized();
        $this->getJson('/api/segments')->assertUnauthorized();
        $this->postJson('/api/segments')->assertUnauthorized();
        $this->deleteJson('/api/segments/'.Str::uuid())->assertUnauthorized();
    }

    public function test_line_uses_the_encoded_polyline_numbers(): void
    {
        $this->assertSame('_p~iF~ps|U?_ulLnnqC?', TrackLine::encode([[38.5, -120.2, 0], [40.7, -120.95, 0]]));
    }

    public function test_line_is_thinned_and_keeps_both_ends(): void
    {
        $this->assertSame(TrackLine::encode([[52.0, 5.8, 0], [52.00015, 5.8, 5], [52.0003, 5.8, 10], [52.00033, 5.8, 11]]), TrackLine::fromStream($this->stream(12)));
        $this->assertSame('', TrackLine::fromStream(['t' => [0, 1], 'd' => [0, 3], 'll' => null]));
        $this->assertSame('', TrackLine::fromStream(['t' => [0, 1, 2], 'd' => [0, 3, 6], 'll' => [[52, 5], [52, 5.1]]]));
        $this->assertSame('', TrackLine::fromStream([]));
    }

    public function test_builds_lines_from_any_source_and_sends_only_what_is_new(): void
    {
        $this->activity('strava-111', $this->stream());
        $this->activity('garmin-222', $this->stream(100, 53.0));
        $this->activity('strava-333', null);
        $this->actingAs(User::factory()->create());

        $first = $this->getJson('/api/tracks')->assertOk()->assertJsonCount(2, 'tracks')->assertJsonPath('more', false);
        $next = $first->json('next');
        $this->assertIsInt($next);
        $this->getJson("/api/tracks?after={$next}")->assertOk()->assertJsonCount(0, 'tracks')->assertJsonPath('next', $next);

        // A cursor from before a rebuild starts over instead of missing everything.
        $this->getJson('/api/tracks?after=999')->assertOk()->assertJsonCount(2, 'tracks');

        // New per-second data (for example with GPS after all) makes the line new again.
        $this->travel(1)->minutes();
        $this->activity('strava-111', $this->stream(200));
        $this->getJson("/api/tracks?after={$next}")->assertOk()->assertJsonCount(1, 'tracks')
            ->assertJsonPath('tracks.0', ['id' => 'strava-111', 'points' => TrackLine::fromStream($this->stream(200))]);
    }

    public function test_long_history_comes_in_batches(): void
    {
        for ($i = 0; $i < 45; $i++) {
            $this->activity('strava-1'.$i, $this->stream(10), 1_790_000_000_000 + $i * 1000);
        }
        $this->actingAs(User::factory()->create());
        $first = $this->getJson('/api/tracks')->assertOk()->assertJsonCount(40, 'tracks')->assertJsonPath('more', true)->assertJsonPath('tracks.0.id', 'strava-144');
        $next = $first->json('next');
        $this->assertIsInt($next);
        $this->getJson("/api/tracks?after={$next}")->assertOk()->assertJsonCount(5, 'tracks')->assertJsonPath('more', false);
    }

    public function test_leaves_out_removed_trainings_and_refuses_a_bad_cursor(): void
    {
        $this->activity('strava-111', $this->stream());
        $this->actingAs(User::factory()->create());
        $this->getJson('/api/tracks')->assertJsonCount(1, 'tracks');
        DB::table('activities')->update(['deleted' => true]);
        $this->getJson('/api/tracks')->assertJsonCount(0, 'tracks');
        $this->getJson('/api/tracks?after=x')->assertUnprocessable();
        $this->getJson('/api/tracks?after=-1')->assertUnprocessable();
    }

    public function test_segments_are_added_listed_and_removed(): void
    {
        $this->actingAs(User::factory()->create());
        $points = TrackLine::fromStream($this->stream());
        $id = $this->postJson('/api/segments', ['name' => ' Heuvel ', 'sport' => 'run', 'distance' => 297, 'points' => $points])->assertCreated()
            ->assertJsonPath('segments.0.name', 'Heuvel')->assertJsonPath('segments.0.points', $points)->json('id');
        $this->assertIsString($id);
        $this->getJson('/api/segments')->assertOk()->assertJsonCount(1, 'segments')->assertJsonPath('segments.0.distance', 297);
        $this->deleteJson("/api/segments/{$id}")->assertOk()->assertJsonCount(0, 'segments');
        $this->deleteJson("/api/segments/{$id}")->assertNotFound();
        $this->deleteJson('/api/segments/abc')->assertNotFound();
    }

    public function test_segment_input_is_checked(): void
    {
        $this->actingAs(User::factory()->create());
        $good = ['name' => 'Heuvel', 'sport' => 'run', 'distance' => 297, 'points' => '_p~iF~ps|U?'];
        foreach ([['name' => ''], ['name' => str_repeat('a', 61)], ['sport' => 'schaken'], ['distance' => 20], ['points' => "abc def<\n"], ['points' => str_repeat('a', 20001)]] as $wrong) {
            $this->postJson('/api/segments', [...$good, ...$wrong])->assertUnprocessable();
        }
        DB::table('segments')->insert(array_map(static fn (int $i): array => ['id' => (string) Str::uuid(), 'name' => "s{$i}", 'sport' => 'run', 'distance_m' => 100, 'points' => '????', 'created_at' => now()], range(1, 200)));
        $this->postJson('/api/segments', $good)->assertUnprocessable();
    }
}
