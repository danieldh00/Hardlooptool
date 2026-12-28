<?php

namespace App\Domains\Account;

use App\Domains\Audit\AuditLog;
use App\Domains\Auth\RememberedDevice;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * "Overal elders uitloggen" (ADR 0005): withdraws "Ingelogd blijven" on every other device by rotating the remember token,
 * and ends the user's other sessions. The current device stays signed in. Meant for a lost or shared device.
 */
final class EndOtherSessionsController
{
    public function __invoke(Request $request, AuditLog $audit, RememberedDevice $device): JsonResponse
    {
        // Ending sessions only works with the database driver; anything else would report a false success
        // (same rule as the emergency brake auth:revoke-sessions). Refuse before changing anything.
        if (config('session.driver') !== 'database') {
            return new JsonResponse(['message' => __('auth.sessions_unsupported')], 503);
        }

        /** @var User $user */
        $user = $request->user();

        $remembered = $device->isRemembered($user);

        // A new token makes every remember cookie, also the one of this browser, worthless.
        $user->forceFill(['remember_token' => Str::random(60)])->save();

        $table = config('session.table');
        $sessions = DB::table(is_string($table) ? $table : 'sessions')
            ->where('user_id', $user->id)
            ->where('id', '!=', $request->session()->getId())
            ->delete();

        if ($remembered) {
            $device->renew($user);
        }

        $audit->record('auth.other_sessions_ended', $user->id, ['sessions' => $sessions]);

        return new JsonResponse(['ended_sessions' => $sessions]);
    }
}
