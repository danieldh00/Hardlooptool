<?php

use App\Domains\Activities\ImportController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:10,1,activities-import'])->post('/activities/import', ImportController::class)->name('activities.import');
