<?php

namespace App\Domains\Admin\Access;

use App\Domains\Admin\AdminApi;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The read side of /api/access: status, tokens, audit log and the overview for "Koppeling testen".
 */
final class AccessController
{
    public function status(Request $request, AdminAccess $access): JsonResponse
    {
        $until = $access->unlockedUntil($request->session());

        return $this->noStore(['passwordSet' => $access->passwordSet(), 'unlocked' => $until !== null, 'unlockedUntil' => $until]);
    }

    public function tokens(AdminAccess $access): JsonResponse
    {
        return $this->noStore(['items' => $access->tokens(), 'env' => $access->envTokens()]);
    }

    public function audit(AdminAccess $access): JsonResponse
    {
        return $this->noStore(['items' => $access->audit()]);
    }

    public function overview(AdminAccess $access, AdminApi $api): JsonResponse
    {
        $tokens = $access->tokens();
        $active = array_values(array_filter($tokens, static fn (array $token): bool => $token['revokedAt'] === null));
        $latest = static function (string $key) use ($active): ?int {
            $times = array_filter(array_column($active, $key), 'is_int');

            return $times === [] ? null : max($times);
        };

        return $this->noStore([
            'enabled' => $active !== [] || $access->envTokens() !== [],
            'basePath' => 'api/admin/v1',
        ] + $api->meta() + [
            'activeTokens' => count($active),
            'envTokens' => $access->envTokens(),
            'lastUsedAt' => $latest('lastUsedAt'),
            'lastSyncAt' => $latest('lastSyncAt'),
        ]);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function noStore(array $data): JsonResponse
    {
        return (new JsonResponse($data))->header('Cache-Control', 'no-store');
    }
}
