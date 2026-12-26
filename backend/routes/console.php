<?php

use App\Domains\Calendar\SyncCalendarJob;
use App\Domains\Garmin\SyncGarminJob;
use App\Domains\Integrations\IntegrationLog;
use App\Domains\Push\SendDuePushJob;
use App\Domains\Strava\StravaSync;
use App\Domains\Strava\SyncStravaJob;
use App\Domains\System\CheckLatestReleaseJob;
use Illuminate\Support\Facades\Schedule;

/*
 * Scheduled tasks. Every domain adds its own lines here; each task runs on the scheduler container
 * (same image as the app, own command) and uses withoutOverlapping so a slow run never piles up.
 */

// Expired sessions are cleaned by Laravel's session lottery; failed jobs older than a week are pruned.
Schedule::command('queue:prune-failed --hours=168')->dailyAt('03:30')->withoutOverlapping(30);

// Integrations (Strava): hourly sync as safety net next to the webhook; the log keeps 30 days.
Schedule::job(new SyncStravaJob)->hourly()->withoutOverlapping(30);
// While old runs are still being fetched (history backfill, laps and streams) sync every 15 minutes.
Schedule::job(new SyncStravaJob)->everyFifteenMinutes()->when(static fn (): bool => app(StravaSync::class)->pending())->withoutOverlapping(30);
Schedule::call(static fn (): int => app(IntegrationLog::class)->prune())->name('integration-log-prune')->dailyAt('03:40');

// Garmin: hourly the last three days of health data and activities (only with a valid key). Between the Strava syncs,
// so Strava usually has a new training first and both do not wait for the same lock.
Schedule::job(new SyncGarminJob)->hourlyAt(20)->withoutOverlapping(30);

// Calendar: every 15 minutes the shared calendar is brought equal to the planning (also after each change).
Schedule::job(new SyncCalendarJob)->everyFifteenMinutes()->withoutOverlapping(10);

// Push: every minute check what is due (training day reminder, Sunday question, load warning).
Schedule::job(new SendDuePushJob)->everyMinute()->withoutOverlapping(5);

// System: once an hour look for a newer release (shown in Settings > Version and updates).
Schedule::job(new CheckLatestReleaseJob)->hourly()->withoutOverlapping(10);
