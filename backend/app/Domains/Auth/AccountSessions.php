<?php

namespace App\Domains\Auth;

use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Signs an account out everywhere, for the server commands.
 */
final class AccountSessions
{
    /**
     * Deleting rows only ends sessions with the database driver; anything else would report a false success.
     */
    public function canEnd(): bool
    {
        return config('session.driver') === 'database';
    }

    /**
     * Deletes all sessions and withdraws "Ingelogd blijven" on every device.
     *
     * @return int number of ended sessions
     */
    public function endAll(User $user): int
    {
        $deleted = DB::table('sessions')->where('user_id', $user->id)->delete();
        $user->forceFill(['remember_token' => null])->save();

        return $deleted;
    }
}
