<?php

use App\Domains\Integrations\LogController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:60,1,integrations'])->group(function (): void {
    Route::get('/integrations/log', LogController::class)->name('integrations.log');
});
