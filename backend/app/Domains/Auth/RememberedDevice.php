<?php

namespace App\Domains\Auth;

use App\Models\User;
use Illuminate\Auth\Recaller;
use Illuminate\Auth\SessionGuard;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cookie;

/**
 * "Ingelogd blijven" (ADR 0005) of the device that sends this request. A password change and "Overal elders uitloggen" withdraw
 * every remember cookie; the device that asked for it gets a new one, so it stays signed in.
 */
final class RememberedDevice
{
    /**
     * Whether this device holds a valid remember cookie of the user. Ask before changing the password or the token.
     */
    public function isRemembered(User $user): bool
    {
        $guard = $this->guard();
        $cookie = $guard->getRequest()->cookies->get($guard->getRecallerName());
        if (! is_string($cookie)) {
            return false;
        }
        $recaller = new Recaller($cookie);
        $token = (string) $user->getRememberToken();

        return $token !== ''
            && $recaller->valid()
            && $recaller->id() === $user->id
            && hash_equals($token, $recaller->token())
            && hash_equals($guard->hashPasswordForCookie($user->getAuthPassword()), $recaller->hash());
    }

    /**
     * Gives this device a new cookie for the current token and password, in the format of Laravel's own guard.
     */
    public function renew(User $user): void
    {
        $guard = $this->guard();
        Cookie::queue(Cookie::make(
            $guard->getRecallerName(),
            $user->id.'|'.$user->getRememberToken().'|'.$guard->hashPasswordForCookie($user->getAuthPassword()),
            config()->integer('auth.guards.web.remember'),
        ));
    }

    private function guard(): SessionGuard
    {
        return Auth::guard('web');
    }
}
