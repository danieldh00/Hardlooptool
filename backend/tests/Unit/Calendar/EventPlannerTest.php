<?php

namespace Tests\Unit\Calendar;

use App\Domains\Calendar\EventPlanner;
use App\Domains\Calendar\WorkoutText;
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
}
