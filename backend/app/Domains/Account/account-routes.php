<?php

use App\Domains\Account\CreateAccountController;
use App\Domains\Account\EndOtherSessionsController;
use App\Domains\Account\ListAccountsController;
use App\Domains\Account\MeController;
use App\Domains\Account\UpdateAthleteController;
use App\Domains\Account\UpdatePhysiqueController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:60,1'])->group(function (): void {
    Route::get('/me', MeController::class)->name('account.me');
    Route::get('/accounts', ListAccountsController::class)->name('account.accounts');
    Route::put('/me/athlete', UpdateAthleteController::class)->name('account.me.athlete');
    Route::put('/me/physique', UpdatePhysiqueController::class)->name('account.me.physique');
});

// "Overal elders uitloggen" (ADR 0030): only ever reduces access, so no password confirmation; a tight limit instead.
Route::middleware(['auth:sanctum', 'throttle:5,1,account-sessions'])->group(function (): void {
    Route::post('/account/sessions/end-others', EndOtherSessionsController::class)->name('account.sessions.end-others');
});

// A new account asks for the password of who creates it, so the limit also slows down guessing that password.
Route::middleware(['auth:sanctum', 'throttle:5,1,account-create'])->group(function (): void {
    Route::post('/accounts', CreateAccountController::class)->name('account.accounts.create');
});
