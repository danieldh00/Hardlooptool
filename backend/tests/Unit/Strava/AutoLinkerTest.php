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

    /**
     * @param  array<string, mixed>  $more
     * @return array<string, mixed>
     */
    private static function planned(string $id, array $more = []): array
    {
        $day = CarbonImmutable::createFromTimestampMs(self::START, 'Europe/Amsterdam')->format('Y-m-d');

        return $more + ['id' => $id, 'updatedAt' => self::START - 86_400_000, 'name' => '5 km wk 2: 6 × 400 m souplesse', 'plannedDates' => [$day], 'planId' => 'plan', 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 2340]]];
    }

    public function test_what_was_planned_that_day_goes_before_the_next_of_the_schedule(): void
    {
        $snapshot = ['trainings' => [self::planned('coach')], 'history' => [self::record('old', 'sp5k2-w1-t1', ['startedAt' => self::START - 5 * 86_400_000])], 'profile' => [['id' => 'athlete', 'activeProgram' => 'souplesse5k']]];
        $link = static fn (array $activities): array => array_column(AutoLinker::plan([...$snapshot, 'activities' => $activities], self::NOW, 'Europe/Amsterdam'), 'trainingId', 'activityId');

        $this->assertSame(['garmin-1' => 'coach'], $link([self::watchRun('garmin-1', self::START)]));
        // A second run that day is an extra one, not the next of the schedule.
        $this->assertSame(['garmin-1' => 'coach'], $link([self::watchRun('garmin-1', self::START), self::watchRun('garmin-2', self::START + 2_400_000)]));
        // On a day without a planning the schedule goes on.
        $this->assertSame(['garmin-1' => 'preset-sp5k2-w1-t2'], $link([self::watchRun('garmin-1', self::START - 86_400_000)]));
    }

    public function test_an_automatic_link_to_the_wrong_training_moves_to_the_planned_one(): void
    {
        $auto = self::record('auto-garmin-1', 'sp5k2-w1-t2', ['activityId' => 'garmin-1', 'rpe' => 7]);
        $correct = static fn (array $history, array $training): array => AutoLinker::corrected(['history' => $history, 'trainings' => [$training]], self::NOW, 'Europe/Amsterdam');

        $fixed = ['trainingId' => 'coach', 'name' => '5 km wk 2: 6 × 400 m souplesse', 'planned' => 2340, 'updatedAt' => 6] + $auto;
        $this->assertEquals([$fixed], $correct([$auto], self::planned('coach')));
        $this->assertSame([], $correct([$fixed], self::planned('coach')));

        // Linked or logged by hand, longer ago, or planned after the run: stays as it is.
        $this->assertSame([], $correct([['id' => 'mine'] + $auto], self::planned('coach')));
        $this->assertSame([], $correct([$auto], self::planned('coach', ['updatedAt' => self::START + 1])));
        $this->assertSame([], AutoLinker::corrected(['history' => [$auto], 'trainings' => [self::planned('coach')]], self::NOW + 4 * 86_400_000, 'Europe/Amsterdam'));
        // The planned one was done in another run, or this is the planned one under the id of its example.
        $this->assertSame([], $correct([$auto, ['trainingId' => 'coach'] + self::record('mine', 'x', ['startedAt' => self::START - 7_200_000])], self::planned('coach')));
        $this->assertSame([], $correct([$auto], self::planned('copy', ['fromPreset' => 'sp5k2-w1-t2'])));
        // Together with the second runner: the training of that phone decides.
        $this->assertSame([], $correct([$auto, self::record('hers', 'sp5k2-w1-t2', ['duo' => 'steady'])], self::planned('coach')));
    }
}
