<?php

namespace App\Domains\Auth\Console;

use App\Domains\Audit\AuditLog;
use App\Domains\Auth\AccountCreator;
use App\Domains\Auth\AccountSessions;
use App\Domains\Auth\SecurityChangeMail;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * For a forgotten password: sets a new one and signs the account out everywhere (ADR 0004).
 */
final class ResetPasswordCommand extends Command
{
    use ReadsPassword;

    protected $signature = 'auth:reset-password
        {email : E-mail address of the account}
        {--password-stdin : Read the password from the first line of stdin (scripts) instead of asking}';

    protected $description = 'Zet een nieuw wachtwoord voor een account en beëindig alle sessies';

    public function handle(AccountSessions $sessions, AuditLog $audit): int
    {
        if (! $sessions->canEnd()) {
            $this->error('Sessiedriver is niet "database"; sessies kunnen zo niet worden beëindigd.');

            return self::FAILURE;
        }

        $user = User::query()->select(['id', 'email'])->where('email', Str::lower(trim((string) $this->argument('email'))))->first();
        if ($user === null) {
            $this->error('Account niet gevonden.');

            return self::FAILURE;
        }

        $password = $this->readPassword();
        if ($password === null) {
            return self::FAILURE;
        }
        $validator = Validator::make(['password' => $password], ['password' => AccountCreator::rules()['password']]);
        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $message) {
                $this->error($message);
            }

            return self::FAILURE;
        }

        $ended = DB::transaction(function () use ($user, $password, $sessions, $audit): int {
            $user->forceFill(['password' => $password])->save();
            $ended = $sessions->endAll($user);
            $audit->record('auth.password_reset', $user->id, ['sessions' => $ended, 'via' => 'cli']);

            return $ended;
        });
        Mail::to($user->email)->queue(new SecurityChangeMail('wachtwoord opnieuw ingesteld'));

        $this->info("Nieuw wachtwoord ingesteld voor {$user->email}; {$ended} sessie(s) beëindigd.");

        return self::SUCCESS;
    }
}
