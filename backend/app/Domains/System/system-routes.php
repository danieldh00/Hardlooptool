<?php

use App\Domains\Admin\Access\AccessUnlocked;
use App\Domains\System\SystemController;
use Illuminate\Support\Facades\Route;

// Version and updates. Reading and looking for a release: signed in. Starting an update: admin password as well.
Route::prefix('system')->middleware(['auth:sanctum', 'throttle:60,1,system'])->group(function (): void {
    Route::get('version', [SystemController::class, 'version'])->name('system.version');
    Route::post('check', [SystemController::class, 'check'])->name('system.check');
    Route::post('update', [SystemController::class, 'update'])->middleware(AccessUnlocked::class)->name('system.update');
});
