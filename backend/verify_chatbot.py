import asyncio
import json
import sys
import io
from app.services.ai_service import AIService

if sys.platform == 'win32':
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

TEST_PROMPTS = [
    "What is artificial intelligence?",
    "Explain machine learning in simple words.",
    "Write a Python program to find the largest number in a list.",
    "What is the difference between TCP and UDP?",
    "Explain recursion with an example.",
    "Why does Python give an IndexError?",
    "How do I create a REST API?",
    "What is quantum computing?",
    "Give me a C program for binary search.",
]

async def run_tests():
    print("=== Testing ORION AI Chatbot Pipeline ===")
    all_passed = True

    for i, prompt in enumerate(TEST_PROMPTS, 1):
        full_response = ""
        async for chunk in AIService.stream_chat(messages=[], user_prompt=prompt):
            if chunk.startswith("data: "):
                body = chunk[6:].strip()
                if body == "[DONE]":
                    break
                try:
                    data = json.loads(body)
                    full_response += data.get("content", "")
                except Exception:
                    pass

        print(f"\n[{i}/{len(TEST_PROMPTS)}] Prompt: \"{prompt}\"")
        print("Response snippet:", full_response[:120].replace('\n', ' '))
        
        # Verification criteria
        if "relates to" in full_response.lower() or "touches on key topics" in full_response.lower():
            print("[FAILED] Detected meta-description in response!")
            all_passed = False
        else:
            print("[PASSED] Direct answer generated successfully.")

    # Multi-turn test
    print("\n[10/10] Multi-Turn History Test: \"What is a Python list?\" -> \"How do I add an item to it?\"")
    history = [
        {"role": "user", "content": "What is a Python list?"},
        {"role": "assistant", "content": "A Python list is an ordered, mutable sequence..."}
    ]
    followup_response = ""
    async for chunk in AIService.stream_chat(messages=history, user_prompt="How do I add an item to it?"):
        if chunk.startswith("data: "):
            body = chunk[6:].strip()
            if body == "[DONE]":
                break
            try:
                data = json.loads(body)
                followup_response += data.get("content", "")
            except Exception:
                pass

    print("Follow-up snippet:", followup_response[:120].replace('\n', ' '))
    if "append" in followup_response.lower() or "insert" in followup_response.lower():
        print("[PASSED] Conversation memory understood context cleanly.")
    else:
        print("[FAILED] Follow-up memory failed.")
        all_passed = False

    if all_passed:
        print("\n=== ALL CHATBOT PIPELINE TESTS PASSED 100% ===")
    else:
        print("\n=== SOME TESTS FAILED ===")

if __name__ == "__main__":
    asyncio.run(run_tests())
