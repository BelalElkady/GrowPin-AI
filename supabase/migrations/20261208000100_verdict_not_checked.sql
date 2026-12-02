-- A run can finish without the quality check when the person switched it off. That is its own
-- verdict, never a pass: sharing, PDFs and downloads then need the same explicit confirmation as a
-- report that did not pass. A new enum value cannot be used in the transaction that adds it.
alter type public.qa_verdict add value if not exists 'not_checked';
