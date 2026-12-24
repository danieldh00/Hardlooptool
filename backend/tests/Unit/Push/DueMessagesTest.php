<?php

namespace Tests\Unit\Push;

use App\Domains\Push\DueMessages;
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
        $this->assertSame('Vandaag hardlopen 🏃', $due['messages'][0]['title']);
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
        $this->assertSame('Welke dagen rennen jullie deze week?', $due['messages'][0]['title']);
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
}
