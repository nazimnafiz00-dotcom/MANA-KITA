const { test, checkBudgets } = require('./shared.js');

test('a budget is never exceeded, and people count towards it, part 2 of 3', () => checkBudgets(1, 3));
