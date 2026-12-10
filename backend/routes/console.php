<?php

use Illuminate\Support\Facades\Schedule;

/*
 * Scheduled tasks. Every domain adds its own lines here; each task runs on the scheduler container
 * (same image as the app, own command) and uses withoutOverlapping so a slow run never piles up.
 */

// Expired sessions are cleaned by Laravel's session lottery; failed jobs older than a week are pruned.
Schedule::command('queue:prune-failed --hours=168')->dailyAt('03:30')->withoutOverlapping(30);

// Integrations (Strava): hourly sync as safety net next to the webhook; the log keeps 30 days.
Schedule::job(new App\Domains\Strava\SyncStravaJob)->hourly()->withoutOverlapping(30);
Schedule::call(static fn (): int => app(App\Domains\Integrations\IntegrationLog::class)->prune())->name('integration-log-prune')->dailyAt('03:40');
