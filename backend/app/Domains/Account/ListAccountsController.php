<?php

namespace App\Domains\Account;

use App\Models\User;
use Illuminate\Http\JsonResponse;

/**
 * Who can sign in to this app.
 */
final class ListAccountsController
{
    public function __invoke(): JsonResponse
    {
        $accounts = User::query()->orderBy('created_at')->orderBy('id')->get(['id', 'name', 'email']);

        return new JsonResponse([
            'accounts' => $accounts->map(static fn (User $user): array => ['id' => $user->id, 'name' => $user->name, 'email' => $user->email])->values()->all(),
        ]);
    }
}
