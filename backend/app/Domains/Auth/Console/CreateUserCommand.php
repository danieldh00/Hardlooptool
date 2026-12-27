<?php

namespace App\Domains\Auth\Console;

use App\Domains\Auth\AccountCreator;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Creates an account. Registration is off (ADR 0004); this is the way to the first account. Later ones can also be made in the app.
 */
final class CreateUserCommand extends Command
{
    protected $signature = 'auth:create-user
        {email : E-mail address of the account}
        {--name=Gebruiker : Display name}
        {--password-stdin : Read the password from the first line of stdin (scripts) instead of asking}';

    protected $description = 'Maak een account aan; daarna kan de gebruiker inloggen';

    public function handle(AccountCreator $accounts): int
    {
        $email = Str::lower(trim((string) $this->argument('email')));
        $name = trim((string) $this->option('name'));
        $password = $this->option('password-stdin') ? $this->readPasswordFromStdin() : $this->askPassword();
        if ($password === null) {
            return self::FAILURE;
        }

        $validator = Validator::make(['email' => $email, 'name' => $name, 'password' => $password], AccountCreator::rules());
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

        $user = $accounts->create($email, $name, $password, ['via' => 'cli']);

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
