<?php

use App\Domains\Calendar\CalendarInfoController;
use App\Domains\Calendar\DisconnectController;
use App\Domains\Calendar\IcsFeedController;
use App\Domains\Calendar\SaveConfigController;
use App\Domains\Calendar\StatusController;
use App\Domains\Calendar\SyncController;
use App\Domains\Calendar\WeekController;
use Illuminate\Support\Facades\Route;

// Routes keep the paths of the previous app (/api/agenda/*): the SPA calls them unchanged.
Route::middleware(['auth:sanctum', 'throttle:60,1,calendar'])->group(function (): void {
    Route::get('/agenda/status', StatusController::class)->name('calendar.status');
    Route::get('/agenda/week', WeekController::class)->name('calendar.week');
    Route::get('/calendar/info', CalendarInfoController::class)->name('calendar.info');
    Route::post('/agenda/disconnect', DisconnectController::class)->name('calendar.disconnect');
});

// Config tests a live connection and sync talks to Microsoft: tighter limits of their own.
Route::middleware(['auth:sanctum', 'throttle:10,60,calendar-config'])->post('/agenda/config', SaveConfigController::class)->name('calendar.config');
Route::middleware(['auth:sanctum', 'throttle:12,1,calendar-sync'])->post('/agenda/sync', SyncController::class)->name('calendar.sync');

// Public on purpose: calendar apps have no cookie. Only on the secret token in the URL, see IcsFeedController.
Route::middleware('throttle:30,1,calendar-feed')->get('/calendar/{token}.ics', IcsFeedController::class)->where('token', '[A-Za-z0-9_-]{32}')->name('calendar.feed');
