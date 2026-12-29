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

    private const NOW = 1_797_000_000_000;

    private const START = self::NOW - 3_600_000;

    /**
     * @param  array<string, mixed>  $more
     * @return array<string, mixed>
     */
    private static function watchRun(string $id, int $startedAt, array $more = []): array
    {
        return $more + ['id' => $id, 'sport' => 'Run', 'source' => 'garmin', 'startedAt' => $startedAt, 'movingTime' => 2000, 'distance' => 6000];
    }

    /**
     * @param  array<string, mixed>  $more
     * @return array<string, mixed>
     */
    private static function record(string $id, string $presetId, array $more = []): array
    {
        return $more + ['id' => $id, 'updatedAt' => 5, 'trainingId' => 'preset-'.$presetId, 'name' => $presetId, 'startedAt' => self::START, 'elapsed' => 2055, 'planned' => 2055, 'completed' => true];
    }

    /**
     * @param  list<array<string, mixed>>  $history
     * @param  list<array<string, mixed>>  $activities
     * @return array<mixed> activity id => training id
     */
    private static function linked(array $history, array $activities): array
    {
        $snapshot = ['history' => $history, 'activities' => $activities, 'profile' => [['id' => 'athlete', 'activeProgram' => 'souplesse5k']]];

        return array_column(AutoLinker::plan($snapshot, self::NOW, 'Europe/Amsterdam'), 'trainingId', 'activityId');
    }

    public function test_a_run_next_to_the_second_runner_is_the_same_training(): void
    {
        $partner = self::record('hers', 'sp5k2-w1-t1', ['duo' => 'steady']);
        $this->assertSame(['garmin-1' => 'preset-sp5k2-w1-t1'], self::linked([$partner], [self::watchRun('garmin-1', self::START + 60_000)]));
        // Hours apart they did not run together, and the training of that day is done.
        $this->assertSame([], self::linked([$partner], [self::watchRun('garmin-1', self::START - 4 * 3_600_000)]));
        // On another day the schedule simply goes on.
        $this->assertSame(['garmin-1' => 'preset-sp5k2-w1-t2'], self::linked([$partner], [self::watchRun('garmin-1', self::START - 48 * 3_600_000)]));
    }

    public function test_a_false_start_or_an_extra_round_does_not_tick_off_the_schedule(): void
    {
        $this->assertSame([], self::linked([], [self::watchRun('garmin-1', self::START, ['movingTime' => 60, 'distance' => 150])]));
        $this->assertSame([], self::linked([], [self::watchRun('garmin-1', self::START, ['distance' => 900])]));
        $this->assertSame(['garmin-1' => 'preset-sp5k2-w1-t1'], self::linked([], [self::watchRun('garmin-1', self::START, ['distance' => null])]));
        $own = self::record('mine', 'sp5k2-w1-t1');
        $this->assertSame([], self::linked([$own], [self::watchRun('garmin-1', self::START), self::watchRun('garmin-2', self::START + 2_400_000)]));
    }

    public function test_the_run_of_the_phone_replaces_the_automatic_record(): void
    {
        $auto = self::record('auto-garmin-1', 'sp5k2-w1-t1', ['activityId' => 'garmin-1', 'rpe' => 6, 'note' => 'zwaar']);
        $own = self::record('mine', 'sp5k2-w1-t1', ['startedAt' => self::START + 30_000, 'note' => 'eigen tekst']);
        $gone = ['id' => 'auto-garmin-1', 'updatedAt' => 6, 'deleted' => true];
        $this->assertEquals([['rpe' => 6, 'updatedAt' => 6] + $own, $gone], AutoLinker::replaced([$auto, $own]));
        $this->assertEquals([$gone], AutoLinker::replaced([$auto, ['rpe' => 4] + $own]));

        foreach ([['duo' => 'steady'], ['startedAt' => self::START + 3_600_000], ['activityId' => 'garmin-2'], ['sport' => 'ride'], ['elapsed' => 40]] as $other) {
            $this->assertSame([], AutoLinker::replaced([$auto, $other + $own]));
        }
    }
}
