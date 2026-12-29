<?php

namespace Tests\Feature\Domains\Watch;

use App\Domains\Garmin\FitFile;
use App\Domains\Watch\FitCourse;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class WatchAppTest extends TestCase
{
    use RefreshDatabase;

    private const LINE = [[52.4100, 5.8300], [52.4110, 5.8300], [52.4110, 5.8320]];

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-12-29 08:00:00');
    }

    public function test_the_web_side_needs_login_and_the_watch_side_a_token(): void
    {
        $this->getJson('/api/watch-app/status')->assertUnauthorized();
        $this->postJson('/api/watch-app/claim', ['code' => '123456'])->assertUnauthorized();
        $this->postJson('/api/watch-app/routes', ['name' => 'Rondje', 'points' => self::LINE])->assertUnauthorized();
        $this->deleteJson('/api/watch-app')->assertUnauthorized();
        $this->getJson('/api/watch-app/items')->assertUnauthorized();
        $this->withToken('fenix_'.str_repeat('a', 40))->getJson('/api/watch-app/items/proef.fit')->assertUnauthorized();
    }

    public function test_a_watch_is_linked_by_typing_its_code(): void
    {
        $pair = $this->postJson('/api/watch-app/pair')->assertOk();
        [$code, $token] = [$pair->json('code'), $pair->json('token')];
        $this->assertIsString($code);
        $this->assertIsString($token);
        $this->withToken($token)->getJson('/api/watch-app/items')->assertUnauthorized();

        $this->actingAs(User::factory()->create());
        $this->getJson('/api/watch-app/status')->assertOk()->assertExactJson(['pairedAt' => null]);
        $this->postJson('/api/watch-app/claim', ['code' => 'abc'])->assertUnprocessable();
        $this->postJson('/api/watch-app/claim', ['code' => $code === '111111' ? '222222' : '111111'])->assertUnprocessable();
        $this->postJson('/api/watch-app/claim', ['code' => $code])->assertOk()->assertExactJson(['pairedAt' => now()->getTimestampMs()]);
        $this->withToken($token)->getJson('/api/watch-app/items')->assertOk();
        $this->postJson('/api/watch-app/claim', ['code' => $code])->assertUnprocessable();

        $this->deleteJson('/api/watch-app')->assertOk()->assertExactJson(['pairedAt' => null]);
        $this->withToken($token)->getJson('/api/watch-app/items')->assertUnauthorized();
    }

    public function test_a_code_expires(): void
    {
        $code = $this->postJson('/api/watch-app/pair')->json('code');
        $this->travel(11)->minutes();
        $this->actingAs(User::factory()->create())->postJson('/api/watch-app/claim', ['code' => $code])->assertUnprocessable();
    }

    public function test_todays_training_comes_first(): void
    {
        $this->link();
        $training = static fn (string $id, string $name, array $days, array $more = []): array => $more + [
            'id' => $id, 'updatedAt' => now()->getTimestampMs(), 'name' => $name, 'plannedDates' => $days,
            'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 600]],
        ];
        $this->postJson('/api/sync', [
            'trainings' => [
                $training('later-0001', 'Over twee dagen', ['2026-12-31']), $training('today-0001', 'Week 1 – 8 × 200 m', ['2026-12-29', '2026-12-30']),
                $training('done-00001', 'Al gedaan', ['2026-12-29']), $training('past-00001', 'Gisteren', ['2026-12-28']), $training('far-000001', 'Volgende maand', ['2027-01-29']),
                $training('bike-00001', 'Fietsen', ['2026-12-29'], ['sport' => 'ride']),
            ],
            'history' => [['id' => 'run-000001', 'updatedAt' => now()->getTimestampMs(), 'trainingId' => 'done-00001', 'name' => 'Al gedaan', 'startedAt' => now()->subHour()->getTimestampMs(), 'elapsed' => 600, 'planned' => 600, 'completed' => true]],
        ])->assertOk();
        $this->postJson('/api/watch-app/routes', ['name' => 'Rondje 8 km', 'points' => self::LINE])->assertOk();

        $this->assertSame([
            ['Vandaag', 'workout', 'Week 1 - 8 x 200 m'], ['Route', 'course', 'Rondje 8 km'], ['Morgen', 'workout', 'Week 1 - 8 x 200 m'],
            ['do 31 dec.', 'workout', 'Over twee dagen'], ['Om te proberen', 'workout', 'Proef 2 x 100 m'],
        ], array_map(static fn (array $item): array => [$item['when'], $item['kind'], $item['name']], $this->items()));
    }

    /** The bytes were checked with Garmin's own FIT SDK; this keeps them that way. */
    public function test_a_training_becomes_a_fit_workout(): void
    {
        $this->link();
        $this->postJson('/api/sync', ['trainings' => [[
            'id' => 'today-0001', 'updatedAt' => now()->getTimestampMs(), 'name' => '8 × 200 m',
            'items' => [
                ['type' => 'step', 'kind' => 'warmup', 'duration' => 600],
                ['type' => 'repeat', 'times' => 8, 'steps' => [['type' => 'step', 'kind' => 'fast', 'duration' => 60, 'distance' => 200], ['type' => 'step', 'kind' => 'easy', 'duration' => 105]]],
                ['type' => 'step', 'kind' => 'cooldown', 'duration' => 300],
            ],
        ]]])->assertOk();

        $file = (string) $this->get('/api/watch-app/items/today-0001.fit')->assertOk()->assertHeader('Content-Type', 'application/vnd.ant.fit')->getContent();
        $this->assertSame('.FIT', substr($file, 8, 4));
        $this->assertStringContainsString("8 x 200 m\0", $file);
        // Step by step: index, name, kind of duration (0 time, 1 distance), length in ms or cm, no target, intensity.
        $step = static fn (int $index, string $name, int $kind, int $length, int $intensity): string => pack('v', $index).$name."\0".pack('CVCVC', $kind, $length, 2, 0, $intensity);
        foreach ([$step(0, 'Inlopen', 0, 600_000, 2), $step(1, 'Snel', 1, 20_000, 0), $step(2, 'Herstel', 0, 105_000, 4), pack('vCVCV', 3, 6, 1, 2, 8), $step(4, 'Uitlopen', 0, 300_000, 3)] as $bytes) {
            $this->assertStringContainsString($bytes, $file);
        }
        $this->get('/api/watch-app/items/gone-00001.fit')->assertNotFound();
        $this->get('/api/watch-app/items/proef.fit')->assertOk();
    }

    public function test_a_route_becomes_a_fit_course(): void
    {
        $this->link();
        $this->postJson('/api/watch-app/routes', ['name' => 'Rondje', 'points' => self::LINE])->assertOk();
        $id = $this->items()[0]['id'] ?? null;
        $this->assertIsString($id);
        $file = (string) $this->get("/api/watch-app/items/{$id}.fit")->assertOk()->getContent();

        $records = FitFile::messages($file)[FitFile::RECORD] ?? [];
        $this->assertCount(3, $records);
        $this->assertEqualsWithDelta(52.4110, ($records[2][0] ?? 0) * 180 / 2 ** 31, 0.00001);
        $this->assertEqualsWithDelta(24_700, $records[2][5] ?? 0, 100);

        $this->postJson('/api/watch-app/routes', ['name' => 'Rondje', 'points' => [[95, 5]]])->assertUnprocessable();
        for ($i = 0; $i < 6; $i++) {
            $this->postJson('/api/watch-app/routes', ['name' => "Rondje {$i}", 'points' => self::LINE])->assertOk();
        }
        $this->assertCount(5, array_filter($this->items(), static fn (array $item): bool => $item['kind'] === 'course'));
    }

    public function test_a_long_route_is_thinned_but_keeps_its_length(): void
    {
        $points = array_map(static fn (int $i): array => [52 + $i * 0.00005, 5.8], range(0, 5000));
        $records = FitFile::messages(FitCourse::encode('Lang', $points, 1_798_000_000))[FitFile::RECORD] ?? [];
        $this->assertLessThanOrEqual(1000, count($records));
        $this->assertGreaterThan(800, count($records));
        $this->assertEqualsWithDelta(2_780_000, $records[count($records) - 1][5] ?? 0, 5_000);
    }

    public function test_a_route_needs_a_linked_watch(): void
    {
        $this->actingAs(User::factory()->create())->postJson('/api/watch-app/routes', ['name' => 'Rondje', 'points' => self::LINE])->assertConflict();
    }

    /**
     * @return list<array<mixed>>
     */
    private function items(): array
    {
        $items = $this->getJson('/api/watch-app/items')->assertOk()->json('items');
        $this->assertIsArray($items);

        return array_values(array_filter($items, 'is_array'));
    }

    private function link(): void
    {
        $pair = $this->postJson('/api/watch-app/pair');
        $this->actingAs(User::factory()->create())->postJson('/api/watch-app/claim', ['code' => $pair->json('code')])->assertOk();
        $token = $pair->json('token');
        $this->assertIsString($token);
        $this->withToken($token);
    }
}
