<?php

namespace Tests\Unit\Calendar;

use App\Domains\Calendar\EventPlanner;
use App\Domains\Calendar\IcsFeed;
use App\Support\Workout\WorkoutText;
use PHPUnit\Framework\TestCase;

final class EventPlannerTest extends TestCase
{
    public function test_outline_and_duration_match_the_previous_app(): void
    {
        $items = [
            ['type' => 'step', 'kind' => 'warmup', 'duration' => 600],
            ['type' => 'repeat', 'times' => 8, 'steps' => [['type' => 'step', 'kind' => 'fast', 'duration' => 60, 'distance' => 200], ['type' => 'step', 'kind' => 'easy', 'duration' => 60]]],
            ['type' => 'step', 'kind' => 'cooldown', 'duration' => 300],
        ];
        $this->assertSame('10:00 · 8 × (200 m + 1:00) · 5:00', WorkoutText::outline($items));
        $this->assertSame(600 + 8 * 120 + 300, WorkoutText::totalDuration($items));
        $this->assertSame('1:02:05', WorkoutText::duration(3725));
        $this->assertSame('1,2 km', WorkoutText::distance(1200));
    }

    public function test_planned_days_become_events_inside_the_window_and_done_ones_get_a_tick(): void
    {
        $training = [
            'id' => 'training-1', 'name' => 'Intervallen', 'notes' => 'Rustig', 'plannedDates' => ['2026-12-12', '2026-12-30', '2025-01-01'],
            'plannedTimes' => ['2026-12-12' => '09:30'],
            'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 1500]],
        ];
        $history = [['trainingId' => 'training-1', 'startedAt' => strtotime('2026-12-12 09:35:00 Europe/Amsterdam') * 1000]];

        $events = EventPlanner::desired([$training], $history, '2026-12-10', 'Europe/Amsterdam', 'https://app.example.test');

        $this->assertSame(['training-1|2026-12-12', 'training-1|2026-12-30'], array_keys($events));
        $timed = $events['training-1|2026-12-12']['event'];
        $this->assertSame('✅ Hardlopen: Intervallen', $timed['subject']);
        $this->assertFalse($timed['isAllDay']);
        $this->assertSame('2026-12-12T09:30:00', data_get($timed, 'start.dateTime'));
        $this->assertSame('2026-12-12T10:00:00', data_get($timed, 'end.dateTime'));
        $this->assertSame('W. Europe Standard Time', data_get($timed, 'start.timeZone'));
        $content = data_get($timed, 'body.content');
        $this->assertIsString($content);
        $this->assertStringContainsString('https://app.example.test/#/run/training-1', $content);
        $allDay = $events['training-1|2026-12-30']['event'];
        $this->assertTrue($allDay['isAllDay']);
        $this->assertSame('free', $allDay['showAs']);
        $this->assertSame('2026-12-31T00:00:00', data_get($allDay, 'end.dateTime'));
        $this->assertSame('🏃 Hardlopen: Intervallen', $allDay['subject']);
    }

    public function test_a_planned_copy_of_an_example_gets_a_tick_and_the_subject_names_the_sport(): void
    {
        $base = ['plannedDates' => ['2026-12-12'], 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 1500]]];
        $trainings = [['id' => 'copy-01', 'name' => 'Week 1', 'fromPreset' => 'souplesse-w1-a'] + $base, ['id' => 'swim-01', 'name' => 'Baantjes', 'sport' => 'swim'] + $base];
        $history = [['trainingId' => 'preset-souplesse-w1-a', 'startedAt' => strtotime('2026-12-12 09:35:00 Europe/Amsterdam') * 1000]];

        $events = EventPlanner::desired($trainings, $history, '2026-12-10', 'Europe/Amsterdam');

        $this->assertSame('✅ Hardlopen: Week 1', $events['copy-01|2026-12-12']['event']['subject']);
        $this->assertSame('🏅 Zwemmen: Baantjes', $events['swim-01|2026-12-12']['event']['subject']);
        $feed = IcsFeed::build($trainings, $history);
        $this->assertStringContainsString('SUMMARY:✅ Week 1', $feed);
        $this->assertStringContainsString('SUMMARY:🏅 Baantjes', $feed);
    }

    public function test_events_of_the_app_are_recognised_whatever_sport_they_name(): void
    {
        $this->assertSame('Baantjes', EventPlanner::nameFromSubject('🏅 Zwemmen: Baantjes'));
        $this->assertSame('Baantjes', EventPlanner::nameFromSubject('🏃 Hardlopen: Baantjes'));
        $this->assertSame('Kracht: benen', EventPlanner::nameFromSubject('✅ Hardlopen: Kracht: benen'));
        $this->assertNull(EventPlanner::nameFromSubject('Zwemmen: diploma'));
    }
}
