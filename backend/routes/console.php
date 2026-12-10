<?php

use Illuminate\Support\Facades\Schedule;

/*
 * Scheduled tasks. Every domain adds its own lines here; each task runs on the scheduler container
 * (same image as the app, own command) and uses withoutOverlapping so a slow run never piles up.
 */

// Expired sessions are cleaned by Laravel's session lottery; failed jobs older than a week are pruned.
Schedule::command('queue:prune-failed --hours=168')->dailyAt('03:30')->withoutOverlapping(30);
