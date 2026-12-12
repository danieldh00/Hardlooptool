<?php

use App\Domains\Watch\WatchWorkoutController;
use Illuminate\Support\Facades\Route;

// Same path as the previous app (/api/watch/<id>.workout): the "Naar Watch" link is a plain download.
Route::middleware(['auth:sanctum', 'throttle:60,1,watch'])
    ->get('/watch/{id}.workout', WatchWorkoutController::class)
    ->where('id', '[A-Za-z0-9_-]{1,100}')
    ->name('watch.workout');
