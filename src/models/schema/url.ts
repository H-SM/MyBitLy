import Joi from 'joi';

import { SHORT_CODE } from '../../constants';

export const createUrlSchema = Joi.object({
  longUrl: Joi.string()
    .trim()
    .uri({ scheme: ['http', 'https'] })
    .max(2048)
    .required()
    .messages({
      'string.uri': 'longUrl must be an http or https URL',
      'string.max': 'longUrl cannot exceed 2048 characters',
      'any.required': 'longUrl is required',
    }),
  customAlias: Joi.string().trim().pattern(SHORT_CODE.PATTERN).messages({
    'string.pattern.base': 'customAlias must be 3 to 32 characters of letters, digits, hyphens or underscores',
  }),
  expiresAt: Joi.date().iso().greater('now').messages({
    'date.greater': 'expiresAt must be in the future',
  }),
}).messages({
  'object.base': 'Request payload must be an object',
});

export default createUrlSchema;
