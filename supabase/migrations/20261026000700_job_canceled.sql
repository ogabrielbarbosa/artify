-- I — coletas: status `canceled` (sozinho: o valor novo não pode ser usado na
-- mesma transação em que nasce; a 20261026000701 usa).
alter type public.job_status add value if not exists 'canceled';
