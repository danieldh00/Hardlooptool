<?php

namespace App\Domains\People;

use Illuminate\Foundation\Http\FormRequest;

/**
 * PUT /api/people/feed/receiver: the account whose workouts the feed of the signed-in account delivers. Any account will do,
 * because all accounts have the same rights (ADR 0011).
 */
final class ChooseReceiverRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return ['receiver' => ['required', 'string', 'uuid', 'exists:users,id']];
    }
}
