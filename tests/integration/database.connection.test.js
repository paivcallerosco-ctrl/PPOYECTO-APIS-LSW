
import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { conectarDB } from '../../src/config/database.config.js';

test('MongoDB: conexión a wheel_manager_test', async () => {
    try {
        await conectarDB({ pruebas: true });

        assert.equal(
            mongoose.connection.name,
            'wheel_manager_test'
        );
    } finally {
        if (mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
    }
});
