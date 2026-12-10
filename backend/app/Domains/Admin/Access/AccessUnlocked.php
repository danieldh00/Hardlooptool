<?php

namespace App\Domains\Admin\Access;

use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Token management needs the unlocked state (admin password entered in this session, 30 minutes).
 */
final class AccessUnlocked
{
    public function __construct(private readonly AdminAccess $access) {}

    public function handle(Request $request, Closure $next): Response
    {
        if ($this->access->unlockedUntil($request->session()) === null) {
            return new JsonResponse(['error' => 'admin_required', 'message' => 'Ontgrendel eerst het beheer met je beheerderswachtwoord.'], 403);
        }

        /** @var Response */
        return $next($request);
    }
}
