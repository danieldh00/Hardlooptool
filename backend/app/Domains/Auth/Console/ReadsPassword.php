<?php

namespace App\Domains\Auth\Console;

use Illuminate\Console\Command;

/**
 * Asks for a new password twice, or reads it from stdin with --password-stdin. Never as an argument: that would end up in the
 * shell history and the process list.
 *
 * @phpstan-require-extends Command
 */
trait ReadsPassword
{
    private function readPassword(): ?string
    {
        return $this->option('password-stdin') ? $this->readPasswordFromStdin() : $this->askPassword();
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
