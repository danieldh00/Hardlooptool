<?php

namespace App\Domains\Auth;

use App\Models\User;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rules\Password;
use Laravel\Fortify\Contracts\UpdatesUserPasswords;

/**
 * Changes the user's password (PUT /api/auth/user/password). Requires the current password.
 * Sanctum's AuthenticateSession (fortify.middleware) then stores the new hash for this session; other sessions are signed out.
 * A device with "Ingelogd blijven" keeps it, the other devices lose it (ADR 0005).
 */
final class UpdateUserPassword implements UpdatesUserPasswords
{
    public function __construct(private readonly RememberedDevice $device) {}

    /**
     * @param  User  $user
     * @param  array<string, mixed>  $input
     */
    public function update($user, array $input): void
    {
        /** @var array{password: string} $valid */
        $valid = Validator::make($input, [
            'current_password' => ['required', 'string', 'current_password:web'],
            'password' => ['required', 'string', Password::min(12)->max(72)->uncompromised(), 'confirmed'],
        ])->validateWithBag('updatePassword');

        $remembered = $this->device->isRemembered($user);
        $user->forceFill(['password' => $valid['password']])->save();
        if ($remembered) {
            $this->device->renew($user);
        }
    }
}
