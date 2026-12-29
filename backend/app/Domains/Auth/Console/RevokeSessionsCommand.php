<?php

namespace App\Domains\Auth\Console;

use App\Domains\Audit\AuditLog;
use App\Domains\Auth\AccountSessions;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

/**
 * Emergency brake: signs the user out everywhere by deleting all sessions and rotating the remember token.
 */
final class RevokeSessionsCommand extends Command
{
    protected $signature = 'auth:revoke-sessions {email : E-mail address of the account}';

    protected $description = 'Noodrem: beëindig alle sessies van een account';

    public function handle(AccountSessions $sessions, AuditLog $audit): int
    {
        if (! $sessions->canEnd()) {
            $this->error('Sessiedriver is niet "database"; sessies kunnen zo niet worden beëindigd.');

            return self::FAILURE;
        }

        $user = User::query()->select(['id', 'email'])->where('email', Str::lower((string) $this->argument('email')))->first();
        if ($user === null) {
            $this->error('Account niet gevonden.');

            return self::FAILURE;
        }

        $deleted = $sessions->endAll($user);
        $audit->record('auth.sessions_revoked', $user->id, ['sessions' => $deleted, 'via' => 'cli']);

        $this->info("{$deleted} sessie(s) beëindigd.");

        return self::SUCCESS;
    }
}
