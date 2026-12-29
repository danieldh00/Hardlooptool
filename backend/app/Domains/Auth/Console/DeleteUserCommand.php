<?php

namespace App\Domains\Auth\Console;

use App\Domains\Audit\AuditLog;
use App\Domains\Auth\AccountSessions;
use App\Domains\People\PersonWorkouts;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Deletes an account, for example one made with a typing error in the address. The training data is shared and stays (ADR 0011).
 * An account that holds workouts of its own is refused, because those would go with it.
 */
final class DeleteUserCommand extends Command
{
    protected $signature = 'auth:delete-user
        {email : E-mail address of the account}
        {--force : Delete without asking (scripts)}';

    protected $description = 'Verwijder een account zonder eigen trainingen; de gedeelde trainingen blijven staan';

    public function handle(AccountSessions $sessions, PersonWorkouts $workouts, AuditLog $audit): int
    {
        if (! $sessions->canEnd()) {
            $this->error('Sessiedriver is niet "database"; sessies kunnen zo niet worden beëindigd.');

            return self::FAILURE;
        }

        $email = Str::lower(trim((string) $this->argument('email')));
        if (! User::query()->where('email', $email)->exists()) {
            $this->error('Account niet gevonden.');

            return self::FAILURE;
        }
        if (! $this->option('force') && ! $this->confirm("Account {$email} verwijderen?")) {
            $this->info('Niets gewijzigd.');

            return self::FAILURE;
        }

        $refusal = DB::transaction(function () use ($email, $sessions, $workouts, $audit): ?string {
            // The lock keeps out a delivery of new workouts, and two deletions that would together remove every account.
            $users = User::query()->select(['id', 'email'])->orderBy('id')->lockForUpdate()->get();
            $user = $users->firstWhere('email', $email);
            if ($user === null) {
                return 'Account niet gevonden.';
            }
            if ($users->count() === 1) {
                return 'Dit is het enige account; zonder account kan niemand meer inloggen.';
            }
            if ($workouts->existFor($user->id)) {
                return 'Dit account heeft eigen trainingen van de Apple Watch; die zouden verloren gaan. Er is niets verwijderd.';
            }
            $ended = $sessions->endAll($user);
            $user->delete();
            $audit->record('user.deleted', $user->id, ['sessions' => $ended, 'via' => 'cli']);

            return null;
        });
        if ($refusal !== null) {
            $this->error($refusal);

            return self::FAILURE;
        }

        $this->info("Account {$email} verwijderd.");

        return self::SUCCESS;
    }
}
