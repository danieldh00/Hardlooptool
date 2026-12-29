<?php

namespace App\Domains\Account;

use App\Domains\Auth\AccountCreator;
use App\Domains\Auth\SecurityChangeMail;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Mail;

/**
 * A signed-in user creates an account for someone else. All accounts have the same rights (ADR 0011), so everyone who
 * already had one gets a mail about it.
 */
final class CreateAccountController
{
    public function __invoke(CreateAccountRequest $request, AccountCreator $accounts): JsonResponse
    {
        /** @var User $creator */
        $creator = $request->user();
        $account = $accounts->create(
            $request->string('email')->toString(),
            $request->string('name')->toString(),
            $request->string('password')->toString(),
            ['via' => 'app', 'created_by' => $creator->id],
        );

        foreach (User::query()->where('id', '!=', $account->id)->pluck('email') as $email) {
            Mail::to($email)->queue(new SecurityChangeMail('account toegevoegd'));
        }

        return new JsonResponse(['id' => $account->id, 'name' => $account->name, 'email' => $account->email], 201);
    }
}
