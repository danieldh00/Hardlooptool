<?php

namespace App\Domains\Calendar;

use Illuminate\Contracts\Queue\ShouldBeUniqueUntilProcessing;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Foundation\Queue\Queueable;

/**
 * Makes the calendar equal to the planning: every 15 minutes and 5 seconds after a change (debounced). Unique only while it
 * waits: a change during a round needs a round of its own, because the running one has already read the planning.
 */
final class SyncCalendarJob implements ShouldBeUniqueUntilProcessing, ShouldQueue
{
    use Dispatchable;
    use Queueable;

    public int $tries = 1;

    public int $uniqueFor = 60;

    public function handle(CalendarSync $sync): void
    {
        try {
            $sync->run();
        } catch (CalendarException) {
            // CalendarSync already logged the failure and stored it as lastError.
        }
    }
}
