<?php

namespace App\Domains\Auth;

use App\Models\User;
use Illuminate\Events\Dispatcher;
use Illuminate\Support\Facades\Mail;
use Laravel\Fortify\Events\PasswordUpdatedViaController;

/**
 * Mails the user after each change to their sign-in details, so an attacker cannot change them unnoticed.
 */
final class NotifyUserOfSecurityChanges
{
    private const array CHANGES = [
        PasswordUpdatedViaController::class => 'wachtwoord gewijzigd',
    ];

    public function subscribe(Dispatcher $events): void
    {
        foreach (self::CHANGES as $class => $change) {
            $events->listen($class, static function (object $event) use ($change): void {
                $user = property_exists($event, 'user') ? $event->user : null;
                if ($user instanceof User) {
                    Mail::to($user->email)->queue(new SecurityChangeMail($change));
                }
            });
        }
    }
}
