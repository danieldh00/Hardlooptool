<?php

namespace App\Providers;

use App\Domains\Audit\AuditLog;
use App\Domains\Audit\FailedPasswordConfirmationResponse;
use App\Domains\Audit\RecordAuthEvents;
use App\Domains\Auth\DummyHash;
use App\Domains\Auth\NotifyUserOfSecurityChanges;
use App\Domains\Auth\UpdateUserPassword;
use App\Models\User;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Illuminate\Support\Str;
use Laravel\Fortify\Contracts\FailedPasswordConfirmationResponse as FailedPasswordConfirmationResponseContract;
use Laravel\Fortify\Fortify;

/**
 * Headless Fortify for the SPA (ADR 0004): sign-in with "Ingelogd blijven", password change. 2FA is not enabled (ADR 0004); the setup leaves room to add it.
 */
final class FortifyServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // In register(), so it is bound before any provider's boot() could resolve the contract.
        $this->app->singleton(FailedPasswordConfirmationResponseContract::class, FailedPasswordConfirmationResponse::class);
    }

    public function boot(): void
    {
        Fortify::updateUserPasswordsUsing(UpdateUserPassword::class);

        // Fortify's own check, with one hash check also for an unknown address (no account enumeration).
        Fortify::authenticateUsing(static function (Request $request): ?User {
            $email = $request->input(Fortify::username());
            $password = $request->input('password');
            if (is_string($email) === false || is_string($password) === false) {
                return null;
            }
            // Full row on purpose (exception to "no SELECT *"): this model becomes the signed-in user for the session,
            // the 2FA challenge and the login events, as in Fortify's own lookup.
            $user = User::query()->where('email', Str::lower($email))->first();
            // Always one hash check, also for an unknown address, so the response time does not reveal which
            // addresses have an account (Fortify's own attempt() has a Timebox for this; this callback replaces it).
            $valid = Hash::check($password, $user === null ? DummyHash::value() : $user->password);
            if ($user === null || $valid === false) {
                return null;
            }

            return $user;
        });

        // ASVS 2.2.1: slow down guessing. Per account+IP, and per IP over all accounts.
        RateLimiter::for('login', function (Request $request): array {
            $username = $request->input(Fortify::username());
            $email = Str::lower(is_string($username) ? $username : '');

            return [
                Limit::perMinute(5)->by($email.'|'.$request->ip())->response(self::lockout('login')),
                Limit::perMinute(20)->by('ip:'.$request->ip())->response(self::lockout('login')),
            ];
        });

        // All Fortify routes (confirm-password, password change, logout): per user, else per IP.
        RateLimiter::for('fortify', function (Request $request): Limit {
            // Sign-in has its own limiter (login).
            if ($request->routeIs('login.store')) {
                return Limit::none();
            }

            $userId = $request->user()?->getAuthIdentifier();

            return Limit::perMinute(10)
                ->by(is_string($userId) ? 'user:'.$userId : 'ip:'.$request->ip())
                ->response(self::lockout('fortify'));
        });

        Event::subscribe(RecordAuthEvents::class);
        Event::subscribe(NotifyUserOfSecurityChanges::class);
    }

    /**
     * Throttle middleware does not dispatch Lockout, so the 429 response itself writes the audit entry.
     *
     * @return \Closure(Request, array<string, string>): JsonResponse
     */
    private static function lockout(string $scope): \Closure
    {
        return static function (Request $request, array $headers) use ($scope): JsonResponse {
            // One entry per scope+IP per minute, so a flood of blocked requests cannot flood the audit log.
            if (Cache::add('audit:lockout:'.$scope.':'.$request->ip(), true, 60)) {
                app(AuditLog::class)->record('auth.lockout', null, ['scope' => $scope]);
            }
            $retryAfter = $headers['Retry-After'] ?? null;

            return new JsonResponse(
                ['message' => __($scope === 'login' ? 'auth.throttle' : 'auth.too_many_attempts', ['seconds' => is_scalar($retryAfter) ? (string) $retryAfter : '60'])],
                429,
                $headers,
            );
        };
    }
}
