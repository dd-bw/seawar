/* ===== 现代战争模组 · 基础架构与自定义大厅界面 ===== */
(function (g) {
    'use strict';

    g.ModEngine.registerMod('mod_modern', {
            meta: {
                        name: '现代战争',
                                apiVersion: 2,
                                        defaultOn: true,
                                                desc: '20x20大地图，八人轮战，硬核兵棋推演。'
            },
                requires: ['mode_default'],

                    // 1. 底层配置：将地图改为 20x20，适配大屏和手机
                        config: {
                                    boardSize: 20,     
                                            cell: 22,          
                                                    terrain: { grid: 6, minLand: 40, minSea: 40 } 
                        },

                            // 2. 预留装备数据（目前放一个测试单位，后续填满）
                                objects: [
                                            { 
                                                            name: 'A_m1', 
                                                                        label: 'M1艾布拉姆斯', 
                                                                                    img: 'img/black.png', // 如果暂无图片，引擎会自动涂黑
                                                                                                placeable: true, 
                                                                                                            shape: [[0,0], [0,1], [1,0], [1,1]]
                                            }
                                ],

                                    // 3. 规则：海陆限制（测试单位暂限陆地）
                                        rules: {
                                                    layers: {
                                                                    'A_m1': { pick: [{ if: { fullyOn: 'land' }, layer: 'lower' }], fallback: 'reject' }
                                                    },
                                                            overlap: { sameLayer: [['A_m1']] }
                                        },

                                            /* =========================================================
                                                 * 4. 补丁区：拦截游戏初始化，替换为现代战争界面
                                                 *      * ========================================================= */
                                                     patches: {
                                                                 // 拦截游戏启动后的 UI 复位函数，在底层逻辑跑完后注入我们的界面
                                                                         'game._resetUIForMods': {
                                                                                         wrap: prev => function() {
                                                                                                             const r = prev.apply(this, arguments);
                                                                                                                             // 检查是否已经注入过，避免重复生成
                                                                                                                                             if (!document.getElementById('modern-lobby')) {
                                                                                                                                                                     createModernLobby();
                                                                                                                                             }
                                                                                                                                                             return r;
                                                                                         }
                                                                         }
                                                     }
    });

    // ================= 界面生成逻辑 =================
    function createModernLobby() {
            // 1. 隐藏原版大厅的各个组件
                const originalIds = ['hsPanel', 'roomPanel', 'joinPanel', 'localPanel', 'menuBar', 'dock', 'shipbar'];
                    originalIds.forEach(id => {
                                const el = document.getElementById(id);
                                        if (el) el.style.display = 'none';
                    });

                        // 2. 创建现代战争的专属全屏面板
                            const lobby = document.createElement('div');
                                lobby.id = 'modern-lobby';
                                    // 配色参考原版网页的深色军事风（深绿/深灰背景，亮蓝边框）
                                        lobby.style.cssText = `
                                                position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
                                                        background-color: #1a1e1a; color: #d4d4d4; font-family: 'Segoe UI', Tahoma, sans-serif;
                                                                display: flex; flex-direction: column; align-items: center; justify-content: center;
                                                                        z-index: 9000; user-select: none;
                                                                            `;

                                                                                // 3. 构建 HTML 结构
                                                                                    lobby.innerHTML = `
                                                                                            <div style="text-align: center; margin-bottom: 50px;">
                                                                                                        <h1 style="color: #4CAF50; letter-spacing: 4px; font-size: 36px; margin: 0 0 10px 0;">现代战争</h1>
                                                                                                                    <p style="color: #888; font-size: 14px; margin: 0;">MODERN WARFARE</p>
                                                                                                                            </div>
                                                                                                                            
                                                                                                                                    <!-- 人数选择面板 -->
                                                                                                                                            <div style="display: flex; align-items: center; background: #2a2e2a; padding: 15px 30px; border-radius: 8px; border: 1px solid #4CAF50; margin-bottom: 30px;">
                                                                                                                                                        <span style="margin-right: 15px; font-weight: bold; color: #ccc;">参战人数：</span>
                                                                                                                                                                    <button class="mw-btn" onclick="window.mwChangeCount(-1)" style="width: 40px; height: 40px; font-size: 20px; background: transparent; color: #4CAF50; border: 1px solid #4CAF50; border-radius: 4px; cursor: pointer;">-</button>
                                                                                                                                                                                <span id="mw-count-display" style="width: 60px; text-align: center; font-size: 24px; font-weight: bold; color: #fff;">2</span>
                                                                                                                                                                                            <button class="mw-btn" onclick="window.mwChangeCount(1)" style="width: 40px; height: 40px; font-size: 20px; background: transparent; color: #4CAF50; border: 1px solid #4CAF50; border-radius: 4px; cursor: pointer;">+</button>
                                                                                                                                                                                                    </div>
                                                                                                                                                                                                    
                                                                                                                                                                                                            <!-- 启动按钮 -->
                                                                                                                                                                                                                    <button onclick="window.mwStartGame()" style="padding: 15px 60px; font-size: 22px; font-weight: bold; background: #4CAF50; color: #1a1e1a; border: none; border-radius: 8px; cursor: pointer; transition: all 0.2s; box-shadow: 0 4px 15px rgba(76, 175, 80, 0.4);">
                                                                                                                                                                                                                                开始轮战
                                                                                                                                                                                                                                        </button>
                                                                                                                                                                                                                                        
                                                                                                                                                                                                                                                <!-- 底部状态栏 -->
                                                                                                                                                                                                                                                        <div style="position: absolute; bottom: 20px; font-size: 12px; color: #555; text-align: center;">
                                                                                                                                                                                                                                                                    <p>系统就绪 · 等待部署指令</p>
                                                                                                                                                                                                                                                                            </div>
                                                                                                                                                                                                                                                                                `;

                                                                                                                                                                                                                                                                                    document.body.appendChild(lobby);

                                                                                                                                                                                                                                                                                        // 4. 逻辑绑定
                                                                                                                                                                                                                                                                                            let playerCount = 2;

                                                                                                                                                                                                                                                                                                window.mwChangeCount = function(delta) {
                                                                                                                                                                                                                                                                                                            playerCount += delta;
                                                                                                                                                                                                                                                                                                                    if (playerCount < 2) playerCount = 2;
                                                                                                                                                                                                                                                                                                                            if (playerCount > 8) playerCount = 8;
                                                                                                                                                                                                                                                                                                                                    document.getElementById('mw-count-display').textContent = playerCount;
                                                                                                                                                                                                                                                                                                };

                                                                                                                                                                                                                                                                                                    window.mwStartGame = function() {
                                                                                                                                                                                                                                                                                                                // 在这里触发进入部署阶段
                                                                                                                                                                                                                                                                                                                        // 目前仅做提示，后续会对接 Game 的 phase 切换
                                                                                                                                                                                                                                                                                                                                alert(`进入轮战模式！当前参战人数：${playerCount} 人。\n下一步将进行阵营选择与军火库配置。`);
                                                                                                                                                                                                                                                                                                                                        
                                                                                                                                                                                                                                                                                                                                                // 隐藏大厅，准备显示地图（后续实现）
                                                                                                                                                                                                                                                                                                                                                        // lobby.style.display = 'none';
                                                                                                                                                                                                                                                                                                    };
    }

})(typeof window !== 'undefined' ? window : global);
                                                                                                                                                                                                                                                                                                    }
                                                                                                                                                                                                                                                                                                }
                    })
    }
                                                                                                                                             }
                                                                                         }
                                                                         }
                                                     }
                                                    }
                                        }
                                            }
                                ]
                        }
            }
    })
})