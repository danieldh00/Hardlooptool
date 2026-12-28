<?php

namespace Tests\Unit\Push;

use App\Domains\Push\DueMessages;
use App\Domains\Push\LoadWarnings;
use App\Domains\Push\PushPrefs;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\TestCase;

final class DueMessagesTest extends TestCase
{
    private const TZ = 'Europe/Amsterdam';

    /** @return list<array<mixed, mixed>> */
    private function trainings(string $day): array
    {
        return [['id' => 'training-1', 'name' => 'Duurloop', 'plannedDates' => [$day], 'plannedTimes' => [$day => '18:30'], 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 1800]]]];
    }

    public function test_reminder_on_a_training_day_is_sent_once_after_the_set_time(): void
    {
        $at = CarbonImmutable::parse('2026-12-11 08:05', self::TZ);
        $due = DueMessages::compute($this->trainings('2026-12-11'), [], PushPrefs::DEFAULTS, [], $at, self::TZ);

        $this->assertCount(1, $due['messages']);
        $this->assertSame('Vandaag op je planning', $due['messages'][0]['title']);
        $this->assertSame('Duurloop om 18:30 (30 min)', $due['messages'][0]['body']);
        $this->assertArrayHasKey('day:2026-12-11', $due['mark']);

        $again = DueMessages::compute($this->trainings('2026-12-11'), [], PushPrefs::DEFAULTS, ['day:2026-12-11' => true], $at, self::TZ);
        $this->assertSame([], $again['messages']);
    }

    public function test_nothing_before_the_time_or_after_21_00_and_nothing_for_done_trainings(): void
    {
        $early = CarbonImmutable::parse('2026-12-11 07:30', self::TZ);
        $this->assertSame([], DueMessages::compute($this->trainings('2026-12-11'), [], PushPrefs::DEFAULTS, [], $early, self::TZ)['messages']);

        $late = CarbonImmutable::parse('2026-12-11 21:30', self::TZ);
        $this->assertSame([], DueMessages::compute($this->trainings('2026-12-11'), [], PushPrefs::DEFAULTS, [], $late, self::TZ)['mark']);

        $done = [['trainingId' => 'training-1', 'startedAt' => CarbonImmutable::parse('2026-12-11 07:00', self::TZ)->getTimestampMs()]];
        $at = CarbonImmutable::parse('2026-12-11 08:05', self::TZ);
        $this->assertSame([], DueMessages::compute($this->trainings('2026-12-11'), $done, PushPrefs::DEFAULTS, [], $at, self::TZ)['messages']);
    }

    public function test_load_warning_counts_runs_that_only_the_watch_recorded(): void
    {
        $at = CarbonImmutable::parse('2026-12-11 08:05', self::TZ);
        $run = static fn (int $back, int $minutes): array => ['id' => "garmin-{$back}", 'sport' => 'Run', 'startedAt' => $at->subDays($back)->getTimestampMs(), 'distance' => 5000, 'movingTime' => $minutes * 60];
        $activities = [$run(1, 90), $run(3, 90), $run(5, 90), $run(10, 30), $run(17, 30), $run(24, 30)];
        $tags = array_column(DueMessages::compute([], [], PushPrefs::DEFAULTS, [], $at, self::TZ, $activities)['messages'], 'tag');
        $this->assertSame(['warn-load'], $tags);
    }

    public function test_missed_training_asks_to_skip_or_reschedule_once(): void
    {
        $at = CarbonImmutable::parse('2026-12-21 08:05', self::TZ);
        $due = DueMessages::compute($this->trainings('2026-12-18'), [], PushPrefs::DEFAULTS, ['day:2026-12-20' => true], $at, self::TZ);
        $this->assertCount(1, $due['messages']);
        $this->assertSame('Training gemist', $due['messages'][0]['title']);
        $this->assertStringContainsString('overgeslagen of doorgepland naar volgende week', $due['messages'][0]['body']);
        $this->assertArrayHasKey('missed:2026-12-18', $due['mark']);

        $again = DueMessages::compute($this->trainings('2026-12-18'), [], PushPrefs::DEFAULTS, ['missed:2026-12-18' => true], $at, self::TZ);
        $this->assertSame([], $again['messages']);

        $ran = [['startedAt' => CarbonImmutable::parse('2026-12-18 12:00', self::TZ)->getTimestampMs()]];
        $this->assertSame([], DueMessages::compute($this->trainings('2026-12-18'), $ran, PushPrefs::DEFAULTS, [], $at, self::TZ)['messages']);
        $walked = [['sport' => 'walk'] + $ran[0]];
        $this->assertCount(1, DueMessages::compute($this->trainings('2026-12-18'), $walked, PushPrefs::DEFAULTS, [], $at, self::TZ)['messages']);
        $this->assertSame([], DueMessages::compute($this->trainings('2026-12-18'), [], PushPrefs::DEFAULTS, [], $at, self::TZ, $ran)['messages']);
    }

    public function test_sunday_question_counts_next_weeks_trainings(): void
    {
        $sunday = CarbonImmutable::parse('2026-12-13 19:10', self::TZ);
        $due = DueMessages::compute($this->trainings('2026-12-15'), [], PushPrefs::DEFAULTS, ['day:2026-12-13' => true], $sunday, self::TZ);

        $this->assertCount(1, $due['messages']);
        $this->assertSame('Welke dagen trainen jullie deze week?', $due['messages'][0]['title']);
        $this->assertStringContainsString('1 training', $due['messages'][0]['body']);
    }

    public function test_prefs_are_cleaned(): void
    {
        $prefs = PushPrefs::clean(['trainingDay' => false, 'dayTime' => '25:00', 'weeklyTime' => '20:15', 'load' => 'ja']);

        $this->assertFalse($prefs['trainingDay']);
        $this->assertSame('08:00', $prefs['dayTime']);
        $this->assertSame('20:15', $prefs['weeklyTime']);
        $this->assertTrue($prefs['load']);
    }

    public function test_a_planned_copy_of_an_example_is_done_when_the_example_was_done(): void
    {
        $copy = [['fromPreset' => 'souplesse-w1-a'] + $this->trainings('2026-12-11')[0]];
        $done = [['trainingId' => 'preset-souplesse-w1-a', 'startedAt' => CarbonImmutable::parse('2026-12-11 07:00', self::TZ)->getTimestampMs()]];
        $at = CarbonImmutable::parse('2026-12-11 08:05', self::TZ);

        $this->assertSame([], DueMessages::compute($copy, $done, PushPrefs::DEFAULTS, [], $at, self::TZ)['messages']);
        $this->assertCount(1, DueMessages::compute($copy, [], PushPrefs::DEFAULTS, [], $at, self::TZ)['messages']);
    }

    public function test_a_time_chosen_after_21_00_is_sent_that_evening(): void
    {
        $prefs = ['weeklyTime' => '21:30', 'dayTime' => '08:00'] + PushPrefs::DEFAULTS;
        $sent = ['day:2026-12-13' => true];
        $at = static fn (string $time): CarbonImmutable => CarbonImmutable::parse('2026-12-13 '.$time, self::TZ);

        $this->assertFalse(DueMessages::mayBeDue($prefs, $sent, $at('21:10'), self::TZ));
        $this->assertTrue(DueMessages::mayBeDue($prefs, $sent, $at('21:35'), self::TZ));
        $this->assertCount(1, DueMessages::compute([], [], $prefs, $sent, $at('21:35'), self::TZ)['messages']);
        $this->assertFalse(DueMessages::mayBeDue($prefs, $sent + ['week:2026-12-13' => true], $at('21:36'), self::TZ));
    }

    public function test_other_sports_in_the_planning_do_not_count_as_more_running(): void
    {
        $history = array_map(static fn (int $days): array => ['trainingId' => null, 'rpe' => 3, 'elapsed' => 2400, 'startedAt' => CarbonImmutable::parse('2026-12-11 07:00', self::TZ)->subDays($days)->getTimestampMs()], [2, 9, 16, 23]);
        $run = ['id' => 'ride-1', 'name' => 'Lange rit', 'plannedDates' => ['2026-12-12'], 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 10800]]];
        $codes = static fn (array $training): array => array_column(LoadWarnings::compute($history, [$training], '2026-12-11', self::TZ), 'code');

        $this->assertContains('planned', $codes($run));
        $this->assertNotContains('planned', $codes(['sport' => 'ride'] + $run));
    }

    public function test_a_heavy_week_next_to_a_light_one_is_no_reason_to_warn(): void
    {
        $history = array_map(static fn (int $days): array => ['trainingId' => null, 'rpe' => 3, 'elapsed' => 6000, 'startedAt' => CarbonImmutable::parse('2026-12-11 07:00', self::TZ)->subDays($days)->getTimestampMs()], [2, 9, 16, 23]);
        $plan = static fn (string $day, int $minutes): array => ['id' => $day, 'name' => $day, 'plannedDates' => [$day], 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => $minutes * 60]]];
        $texts = static fn (array ...$trainings): array => array_column(array_filter(LoadWarnings::compute($history, array_values($trainings), '2026-12-11', self::TZ), static fn (array $w): bool => $w['code'] === 'planned'), 'text');

        $this->assertSame([], $texts($plan('2026-12-12', 140), $plan('2026-12-19', 80)));
        $this->assertStringStartsWith('De komende 7 dagen staat 140 min gepland, 40% meer', implode($texts($plan('2026-12-12', 140))));
        $this->assertStringStartsWith('De komende twee weken staat gemiddeld 150 min per week gepland, 50% meer', implode($texts($plan('2026-12-12', 140), $plan('2026-12-19', 160))));
    }

    public function test_expiring_garmin_key_is_announced_14_and_3_days_before(): void
    {
        $this->assertSame([], $this->keyMessages('2027-03-05', []));
        $this->assertStringContainsString('over 14 dagen', $this->keyMessages('2027-03-06', [])[0] ?? '');
        $announced = ['garmin-key:2027-03-20:14' => true];
        $this->assertSame([], $this->keyMessages('2027-03-08', $announced));
        $this->assertStringContainsString('over 3 dagen', $this->keyMessages('2027-03-17', $announced)[0] ?? '');
        $this->assertSame([], $this->keyMessages('2027-03-18', $announced + ['garmin-key:2027-03-20:3' => true]));
        $this->assertStringContainsString('morgen', $this->keyMessages('2027-03-19', [])[0] ?? '');
        $this->assertSame([], $this->keyMessages('2027-03-21', []));
    }

    /**
     * @param  array<string, mixed>  $sent
     * @return list<string>
     */
    private function keyMessages(string $day, array $sent): array
    {
        return array_column(DueMessages::compute([], [], PushPrefs::DEFAULTS, $sent, CarbonImmutable::parse($day.' 08:05', self::TZ), self::TZ, [], '2027-03-20')['messages'], 'body');
    }
}
