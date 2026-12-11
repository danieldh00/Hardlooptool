<?php

namespace App\Domains\System;

use App\Domains\Admin\Access\AccessConfirmRequest;
use App\Domains\Admin\Access\AdminAccess;
use App\Domains\Admin\AdminError;
use App\Domains\Audit\AuditLog;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Settings > "Versie en updates": show the running version, look for a release, ask for an update.
 * Starting an update needs the unlocked admin state and the admin password; the update itself runs on the host.
 */
final class SystemController
{
    public function version(VersionInfo $info): JsonResponse
    {
        return (new JsonResponse($info->get()))->header('Cache-Control', 'no-store');
    }

    public function check(): JsonResponse
    {
        CheckLatestReleaseJob::dispatch();

        return new JsonResponse(['ok' => true], 202);
    }

    public function update(AccessConfirmRequest $request, AdminAccess $access, VersionInfo $info, AuditLog $audit): JsonResponse
    {
        $user = $request->user();
        if (! $user instanceof User) {
            abort(401);
        }
        $password = $request->validated('password');
        $access->confirm($user, is_string($password) ? $password : '');
        if ($info->busy()) {
            throw new AdminError(409, 'update_busy', 'Er loopt al een update.');
        }
        UpdateRequest::query()->create(['requested_by' => $user->id, 'status' => 'pending', 'from_version' => $info->current(), 'requested_at' => now()]);
        $audit->record('system.update_requested', $user->id, ['from' => $info->current()]);

        return new JsonResponse(['update' => $info->get()['update']], 202);
    }
}
