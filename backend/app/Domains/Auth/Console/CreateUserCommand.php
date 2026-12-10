<?php

namespace App\Domains\Auth\Console;

use App\Domains\Audit\AuditLog;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;

/**
 * Creates an account. Registration is off (ADR 0009), so this server CLI command is the only way in.
 */
final class CreateUserCommand extends Command
{
    protected $signature = 'auth:create-user
        {email : E-mail address of the account}
        {--name=Gebruiker : Display name}
        {--password-stdin : Read the password from the first line of stdin (scripts) instead of asking}';

    protected $description = 'Maak een account aan; daarna kan de gebruiker inloggen';

    public function handle(AuditLog $audit): int
    {
        $email = Str::lower(trim((string) $this->argument('email')));
        $name = trim((string) $this->option('name'));
        $password = $this->option('password-stdin') ? $this->readPasswordFromStdin() : $this->askPassword();
        if ($password === null) {
            return self::FAILURE;
        }

        // Same password rule as a password change (UpdateUserPassword), plus a valid address.
        $validator = Validator::make(
            ['email' => $email, 'name' => $name, 'password' => $password],
            [
                'email' => ['required', 'string', 'email:rfc', 'max:255'],
                'name' => ['required', 'string', 'max:255'],
                'password' => ['required', 'string', Password::min(12)->max(72)->uncompromised()],
            ],
        );
        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $message) {
                $this->error($message);
            }

            return self::FAILURE;
        }

        if (User::query()->where('email', $email)->exists()) {
            $this->error('Er bestaat al een account met dit e-mailadres.');

            return self::FAILURE;
        }

        $user = DB::transaction(function () use ($email, $name, $password, $audit): User {
            $user = (new User)->forceFill(['name' => $name, 'email' => $email, 'password' => $password]);
            $user->save();
            $audit->record('user.created', $user->id, ['via' => 'cli']);

            return $user;
        });

        $this->info("Account {$user->email} aangemaakt.");

        return self::SUCCESS;
    }

    private function askPassword(): ?string
    {
        $password = $this->secret('Wachtwoord (min. 12 tekens)');
        if (! is_string($password) || $password === '') {
            $this->error('Geen wachtwoord ingevoerd; gebruik een terminal of --password-stdin.');

            return null;
        }
        if ($password !== $this->secret('Herhaal het wachtwoord')) {
            $this->error('De wachtwoorden komen niet overeen.');

            return null;
        }

        return $password;
    }

    private function readPasswordFromStdin(): ?string
    {
        $line = fgets(STDIN);
        if ($line === false) {
            $this->error('Geen wachtwoord op stdin.');

            return null;
        }

        return rtrim($line, "\r\n");
    }
}
