<?php

namespace App\Domains\Auth;

use App\Domains\Audit\AuditLog;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rules\Password;

/**
 * Creates an account, for the server command and for a signed-in user (ADR 0004). There is no open registration.
 */
final class AccountCreator
{
    public function __construct(private readonly AuditLog $audit) {}

    /**
     * Same password rule as a password change (UpdateUserPassword), plus a valid address. The address must be lower case.
     *
     * @return array{email: list<string>, name: list<string>, password: list<string|Password>}
     */
    public static function rules(): array
    {
        return [
            'email' => ['required', 'string', 'email:rfc', 'max:255'],
            'name' => ['required', 'string', 'max:255'],
            'password' => ['required', 'string', Password::min(12)->max(72)->uncompromised()],
        ];
    }

    /**
     * @param  array<string, scalar|null>  $context  how it was created, for the audit log
     */
    public function create(string $email, string $name, string $password, array $context): User
    {
        return DB::transaction(function () use ($email, $name, $password, $context): User {
            $user = (new User)->forceFill(['name' => $name, 'email' => $email, 'password' => $password]);
            $user->save();
            $this->audit->record('user.created', $user->id, $context);

            return $user;
        });
    }
}
