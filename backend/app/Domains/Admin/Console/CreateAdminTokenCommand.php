<?php

namespace App\Domains\Admin\Console;

use App\Domains\Admin\AdminTokens;
use Illuminate\Console\Command;

/**
 * Makes a Bearer token for the admin API. The token is shown once; only its hash is stored.
 */
final class CreateAdminTokenCommand extends Command
{
    protected $signature = 'admin:token {name : Naam van het token, bv. Dashboard} {scope=read : read of write}';

    protected $description = 'Maak een token voor de admin-API (wordt één keer getoond)';

    public function handle(AdminTokens $tokens): int
    {
        try {
            $created = $tokens->create((string) $this->argument('name'), (string) $this->argument('scope'));
        } catch (\InvalidArgumentException $error) {
            $this->error($error->getMessage());

            return self::FAILURE;
        }

        $this->info("Token {$created['model']->name} ({$created['model']->scope}) aangemaakt. Bewaar het nu; het wordt niet nog eens getoond:");
        $this->line($created['token']);

        return self::SUCCESS;
    }
}
