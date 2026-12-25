<?php

namespace Tests\Unit\Strava;

use App\Domains\Strava\AutoLinker;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The PHP port must give exactly what the previous implementation gave: autolink-contract.json holds inputs and
 * the output of planAutoLinks (generate-autolink.cjs).
 */
final class AutoLinkerTest extends TestCase
{
    /**
     * @return iterable<string, array{0: array<string, mixed>, 1: int, 2: string, 3: list<array<string, mixed>>}>
     */
    public static function cases(): iterable
    {
        $path = dirname(__DIR__, 2).'/Fixtures/autolink-contract.json';
        $data = json_decode((string) file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
        /** @var array<string, array{snapshot: array<string, mixed>, now: int, timeZone: string, expected: list<array<string, mixed>>}> $cases */
        $cases = is_array($data) ? $data : [];
        foreach ($cases as $name => $case) {
            yield (string) $name => [$case['snapshot'], $case['now'], $case['timeZone'], $case['expected']];
        }
    }

    /**
     * @param  array<string, mixed>  $snapshot
     * @param  list<array<string, mixed>>  $expected
     */
    #[DataProvider('cases')]
    public function test_matches_the_previous_implementation(array $snapshot, int $now, string $timeZone, array $expected): void
    {
        $history = is_array($snapshot['history'] ?? null) ? $snapshot['history'] : [];
        $existing = [];
        foreach ($history as $h) {
            if (is_array($h) && is_string($h['id'] ?? null)) {
                $existing[$h['id']] = true;
            }
        }

        $this->assertEquals($expected, AutoLinker::plan($snapshot, $now, $timeZone, $existing));
    }

    public function test_a_run_is_never_linked_to_another_sport(): void
    {
        $now = 1_797_000_000_000;
        $start = $now - 3_600_000;
        $day = CarbonImmutable::createFromTimestampMs($start, 'Europe/Amsterdam')->format('Y-m-d');
        $planned = static fn (string $id, array $more): array => ['id' => $id, 'name' => $id, 'plannedDates' => [$day], 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 1800]]] + $more;
        $run = ['id' => 'strava-1', 'sport' => 'Run', 'source' => 'strava', 'startedAt' => $start, 'movingTime' => 1800, 'distance' => 5000];
        $swim = ['id' => 'history-1', 'sport' => 'swim', 'trainingId' => null, 'startedAt' => $start - 600_000, 'elapsed' => 900, 'completed' => true];

        $this->assertSame([], AutoLinker::plan(['trainings' => [$planned('swim-1', ['sport' => 'swim'])], 'activities' => [$run]], $now, 'Europe/Amsterdam'));
        $links = AutoLinker::plan(['trainings' => [$planned('swim-1', ['sport' => 'swim']), $planned('run-1', [])], 'history' => [$swim], 'activities' => [$run]], $now, 'Europe/Amsterdam');
        $this->assertSame(['run-1'], array_column($links, 'trainingId'));
    }
}
