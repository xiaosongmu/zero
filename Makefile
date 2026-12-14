.PHONY: dev test typecheck deploy

dev:
	NODE_ENV=development npx tsx watch host/index.ts

test:
	npm test

typecheck:
	npm run typecheck

deploy:
	git push origin main && ssh zero@zero-mini 'cd ~/zero && ./scripts/deploy.sh'
