<?php

namespace App\Domains\Admin\Access;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The write side of /api/access: password, unlock and lock, create, rotate and revoke tokens. Every change asks for the
 * admin password again.
 */
final class AccessWriteController
{
    public function password(AccessPasswordRequest $request, AdminAccess $access): JsonResponse
    {
        $input = $request->safe();
        $result = $access->savePassword(
            $this->user($request),
            $request->session(),
            self::string($input['newPassword'] ?? null),
            self::nullableString($input['accessCode'] ?? null),
            self::nullableString($input['password'] ?? null),
            ($input['reset'] ?? false) === true,
        );

        return new JsonResponse(['ok' => true, 'unlockedUntil' => $result['unlockedUntil'], 'revoked' => $result['revoked']]);
    }

    public function unlock(AccessConfirmRequest $request, AdminAccess $access): JsonResponse
    {
        $until = $access->unlock($this->user($request), $request->session(), self::string($request->validated('password')));

        return new JsonResponse(['ok' => true, 'unlockedUntil' => $until]);
    }

    public function lock(Request $request, AdminAccess $access): JsonResponse
    {
        $access->lock($request->session());

        return new JsonResponse(['ok' => true]);
    }

    public function createToken(AccessTokenRequest $request, AdminAccess $access): JsonResponse
    {
        $user = $this->user($request);
        $access->confirm($user, self::string($request->validated('password')));

        return new JsonResponse($access->createToken($user, self::string($request->validated('name')), self::string($request->validated('scope'))), 201);
    }

    public function rotateToken(AccessConfirmRequest $request, AdminAccess $access, string $id): JsonResponse
    {
        $user = $this->user($request);
        $access->confirm($user, self::string($request->validated('password')));

        return new JsonResponse($access->rotateToken($user, $id));
    }

    public function revokeToken(AccessConfirmRequest $request, AdminAccess $access, string $id): JsonResponse
    {
        $user = $this->user($request);
        $access->confirm($user, self::string($request->validated('password')));

        return new JsonResponse(['item' => $access->revokeToken($user, $id)]);
    }

    private function user(Request $request): User
    {
        $user = $request->user();
        if (! $user instanceof User) {
            abort(401);
        }

        return $user;
    }

    private static function string(mixed $value): string
    {
        return is_string($value) ? $value : '';
    }

    private static function nullableString(mixed $value): ?string
    {
        return is_string($value) ? $value : null;
    }
}
