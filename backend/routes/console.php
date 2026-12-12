<?php

use App\Domains\Calendar\SyncCalendarJob;
use App\Domains\Integrations\IntegrationLog;
use App\Domains\Push\SendDuePushJob;
use App\Domains\Routeplanner\Console\WarmRoadsCommand;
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
Schedule::call(static fn (): int => app(IntegrationLog::class)->prune())->name('integration-log-prune')->dailyAt('03:40');

// Calendar: every 15 minutes the shared calendar is brought equal to the planning (also after each change).
Schedule::job(new SyncCalendarJob)->everyFifteenMinutes()->withoutOverlapping(10);

// Push: every minute check what is due (training day reminder, Sunday question, load warning).
Schedule::job(new SendDuePushJob)->everyMinute()->withoutOverlapping(5);

// System: once an hour look for a newer release (shown in Settings > Version and updates).
Schedule::job(new CheckLatestReleaseJob)->hourly()->withoutOverlapping(10);

// Routeplanner: every night fill and refresh the road tiles around the home area (only missing or older than ttl_days are fetched).
Schedule::command(WarmRoadsCommand::class)->dailyAt('04:10')->withoutOverlapping(60);
