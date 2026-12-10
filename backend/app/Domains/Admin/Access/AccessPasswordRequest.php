<?php

namespace App\Domains\Admin\Access;

use Illuminate\Foundation\Http\FormRequest;

/**
 * POST /api/access/password: set (accessCode = password of your own account), change (password = current admin password)
 * or reset (reset = true with accessCode).
 */
final class AccessPasswordRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            'newPassword' => ['required', 'string', 'max:1000'],
            'accessCode' => ['nullable', 'string', 'max:1000'],
            'password' => ['nullable', 'string', 'max:1000'],
            'reset' => ['nullable', 'boolean'],
        ];
    }
}
